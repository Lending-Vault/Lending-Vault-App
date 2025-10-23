import { expect } from "chai";
import { ethers } from "hardhat";
import { anyValue } from "@nomicfoundation/hardhat-chai-matchers/withArgs";

describe("VaultManager", function () {
  let vaultManager: any;
  let mockUSDC: any;
  let mockUSDT: any;
  let mockWETH: any;
  let ethUsdPriceFeed: any;
  let usdtUsdPriceFeed: any;
  
  let owner: any;
  let user1: any;
  let user2: any;
  let liquidator: any;

  const ETH_PRICE = 2000 * 1e8; // $2000 with 8 decimals
  const USDT_PRICE = 1 * 1e8; // $1 with 8 decimals
  const USDC_PRICE = 1 * 1e8; // $1 with 8 decimals

  beforeEach(async function () {
    [owner, user1, user2, liquidator] = await ethers.getSigners();
    
    // Deploy Mock ERC20 tokens
    const MockERC20Factory = await ethers.getContractFactory("MockERC20");
    
    mockUSDC = await MockERC20Factory.deploy("Mock USDC", "USDC", 6);
    await mockUSDC.waitForDeployment();
    
    mockUSDT = await MockERC20Factory.deploy("Mock USDT", "USDT", 6);
    await mockUSDT.waitForDeployment();
    
    mockWETH = await MockERC20Factory.deploy("Mock WETH", "WETH", 18);
    await mockWETH.waitForDeployment();
    
    // Deploy Mock Price Feeds
    const MockPriceFeedFactory = await ethers.getContractFactory("MockPriceFeed");
    
    ethUsdPriceFeed = await MockPriceFeedFactory.deploy();
    await ethUsdPriceFeed.waitForDeployment();
    await ethUsdPriceFeed.setPrice(ETH_PRICE);
    
    usdtUsdPriceFeed = await MockPriceFeedFactory.deploy();
    await usdtUsdPriceFeed.waitForDeployment();
    await usdtUsdPriceFeed.setPrice(USDT_PRICE);
    
    // Deploy VaultManager
    const VaultManagerFactory = await ethers.getContractFactory("VaultManager");
    vaultManager = await VaultManagerFactory.deploy(
      await mockUSDT.getAddress(),
      await mockWETH.getAddress(),
      await ethUsdPriceFeed.getAddress(),
      await usdtUsdPriceFeed.getAddress()
    );
    await vaultManager.waitForDeployment();
    
    // Mint tokens for testing
    const usdcAmount = ethers.parseUnits("10000", 6); // 10K USDC
    const usdtAmount = ethers.parseUnits("10000", 6); // 10K USDT
    const wethAmount = ethers.parseUnits("10", 18); // 10 WETH
    
    await mockUSDC.mint(user1.address, usdcAmount);
    await mockUSDC.mint(user2.address, usdcAmount);
    await mockUSDC.mint(liquidator.address, usdcAmount);
    
    await mockUSDT.mint(user1.address, usdtAmount);
    await mockUSDT.mint(user2.address, usdtAmount);
    await mockUSDT.mint(liquidator.address, usdtAmount);
    
    await mockWETH.mint(user1.address, wethAmount);
    await mockWETH.mint(user2.address, wethAmount);
    await mockWETH.mint(liquidator.address, wethAmount);
    
    // Fund VaultManager with USDT for lending
    const vaultManagerUSDTAmount = ethers.parseUnits("100000", 6); // 100K USDT for lending
    await mockUSDT.mint(await vaultManager.getAddress(), vaultManagerUSDTAmount);
  });

  describe("Deployment", function () {
    it("Should set the right immutable variables", async function () {
      expect(await vaultManager.USDT_ADDRESS()).to.equal(await mockUSDT.getAddress());
      expect(await vaultManager.collateralToken()).to.equal(await mockWETH.getAddress());
    });

    it("Should have correct constants", async function () {
      expect(await vaultManager.INTEREST_RATE()).to.equal(800);
      expect(await vaultManager.BASIS_POINTS()).to.equal(10000);
      expect(await vaultManager.LTV_RATIO()).to.equal(5000);
      expect(await vaultManager.LIQUIDATION_PENALTY()).to.equal(1000);
      expect(await vaultManager.DUST_THRESHOLD()).to.equal(1000000);
    });
  });

  describe("Core Functionality", function () {
    it("Should allow users to deposit collateral", async function () {
      const depositAmount = ethers.parseUnits("5", 18); // 5 WETH
      
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      
      await expect(vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount))
        .to.emit(vaultManager, "Deposited")
        .withArgs(user1.address, await mockWETH.getAddress(), depositAmount);
      
      expect(await vaultManager.getUserCollateral(user1.address, await mockWETH.getAddress()))
        .to.equal(depositAmount);
    });

    it("Should allow borrowing within limits", async function () {
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      // 10 WETH * $2000 = $20,000 collateral value
      // Max borrow at 50% LTV = $10,000 USDT
      const borrowAmount = ethers.parseUnits("5000", 6); // 5000 USDT (> DUST_THRESHOLD)
      
      await expect(vaultManager.connect(user1).borrow(borrowAmount))
        .to.emit(vaultManager, "Borrowed")
        .withArgs(user1.address, borrowAmount, anyValue);
      
      expect(await vaultManager.getUserDebt(user1.address)).to.be.closeTo(borrowAmount, 100);
    });

    it("Should calculate interest correctly", async function () {
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      const borrowAmount = ethers.parseUnits("5000", 6); // 5000 USDT
      await vaultManager.connect(user1).borrow(borrowAmount);
      
      // Advance time by 1 year
      await ethers.provider.send("evm_increaseTime", [365 * 24 * 60 * 60]);
      await ethers.provider.send("evm_mine");
      
      const principal = ethers.parseUnits("5000", 6);
      const expectedInterest = (principal * 800n) / 10000n; // 8% of principal
      const expectedTotal = principal + expectedInterest;
      
      const totalDebt = await vaultManager.getUserDebt(user1.address);
      expect(totalDebt).to.be.closeTo(expectedTotal, 100);
    });

    it("Should allow full repayment", async function () {
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      const borrowAmount = ethers.parseUnits("5000", 6); // 5000 USDT
      await vaultManager.connect(user1).borrow(borrowAmount);
      
      // Wait a bit to ensure we have the latest debt calculation
      await ethers.provider.send("evm_mine", []);
      
      const totalDebt = await vaultManager.getUserDebt(user1.address); // Get rounded debt
      
      await mockUSDT.connect(user1).approve(await vaultManager.getAddress(), totalDebt);
      
      await expect(vaultManager.connect(user1).repay(totalDebt))
        .to.emit(vaultManager, "Repaid")
        .withArgs(user1.address, totalDebt);
      
      expect(await vaultManager.getUserDebt(user1.address)).to.equal(0);
    });

    it("Should allow withdrawal without debt", async function () {
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      const withdrawAmount = ethers.parseUnits("3", 18); // 3 WETH
      
      await expect(vaultManager.connect(user1).withdraw(await mockWETH.getAddress(), withdrawAmount))
        .to.emit(vaultManager, "Withdrawn")
        .withArgs(user1.address, await mockWETH.getAddress(), withdrawAmount);
      
      expect(await vaultManager.getUserCollateral(user1.address, await mockWETH.getAddress()))
        .to.equal(depositAmount - withdrawAmount);
    });

    it("Should allow liquidation of unhealthy positions", async function () {
      // Set up user with collateral and debt
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      const borrowAmount = ethers.parseUnits("8000", 6); // 8000 USDT (high LTV)
      await vaultManager.connect(user1).borrow(borrowAmount);
      
      // Set low liquidation threshold for user
      await vaultManager.connect(user1).setUserLiquidationThreshold(12000); // 120%
      
      // Drop ETH price significantly to make position unhealthy
      await ethUsdPriceFeed.setPrice(800 * 1e8); // Drop to $800 (very low)
      
      const userDebt = await vaultManager.getUserDebt(user1.address);
      
      // Check that health factor is below threshold
      const healthFactor = await vaultManager.getHealthFactor(user1.address);
      const userThreshold = await vaultManager.getUserLiquidationThreshold(user1.address);
      expect(healthFactor).to.be.lessThan(userThreshold);
      
      // Liquidator needs to approve the liquidation amount
      const liquidationAmount = userDebt + (userDebt * 1000n) / 10000n; // Add 10% penalty
      await mockUSDT.connect(liquidator).approve(await vaultManager.getAddress(), liquidationAmount);
      
      await expect(vaultManager.connect(liquidator).liquidate(user1.address))
        .to.emit(vaultManager, "Liquidated")
        .withArgs(
          user1.address,
          liquidator.address,
          userDebt,
          anyValue // collateralSeized
        );
      
      // Check user position is reset
      expect(await vaultManager.getUserDebt(user1.address)).to.equal(0);
      expect(await vaultManager.getUserCollateral(user1.address, await mockWETH.getAddress())).to.equal(0);
    });
  });

  describe("Error Cases", function () {
    it("Should reject zero amount deposits", async function () {
      await expect(
        vaultManager.connect(user1).deposit(await mockWETH.getAddress(), 0)
      ).to.be.revertedWithCustomError(vaultManager, "InvalidAmount");
    });

    it("Should reject zero amount borrows", async function () {
      await expect(
        vaultManager.connect(user1).borrow(0)
      ).to.be.revertedWithCustomError(vaultManager, "InvalidAmount");
    });

    it("Should reject borrowing without collateral", async function () {
      await expect(
        vaultManager.connect(user2).borrow(ethers.parseUnits("1000", 6))
      ).to.be.revertedWithCustomError(vaultManager, "InsufficientCollateral");
    });

    it("Should reject borrowing exceeding limits", async function () {
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      // Try to borrow more than 50% LTV
      const borrowAmount = ethers.parseUnits("15000", 6); // 15000 USDT
      
      await expect(
        vaultManager.connect(user1).borrow(borrowAmount)
      ).to.be.revertedWithCustomError(vaultManager, "InsufficientCollateral");
    });

    it("Should reject withdrawal that would make position unhealthy", async function () {
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      // Borrow maximum amount
      const borrowAmount = ethers.parseUnits("5000", 6); // 5000 USDT
      await vaultManager.connect(user1).borrow(borrowAmount);
      
      // Try to withdraw too much collateral
      const withdrawAmount = ethers.parseUnits("8", 18); // 8 WETH
      
      await expect(
        vaultManager.connect(user1).withdraw(await mockWETH.getAddress(), withdrawAmount)
      ).to.be.revertedWithCustomError(vaultManager, "BelowMinimumHealth");
    });

    it("Should reject liquidation of healthy positions", async function () {
      // Set up user with collateral and debt
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      const borrowAmount = ethers.parseUnits("5000", 6); // 5000 USDT
      await vaultManager.connect(user1).borrow(borrowAmount);
      
      // Position should be healthy with current prices
      await expect(
        vaultManager.connect(liquidator).liquidate(user1.address)
      ).to.be.revertedWithCustomError(vaultManager, "PositionNotLiquidatable");
    });
  });

  describe("Helper Functions", function () {
    it("Should return correct user position", async function () {
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      const borrowAmount = ethers.parseUnits("5000", 6); // 5000 USDT
      await vaultManager.connect(user1).borrow(borrowAmount);
      
      const [totalCollateralValue, totalDebt, healthFactor] = await vaultManager.getUserPosition(user1.address);
      
      // 10 WETH * $2000 = $20,000 collateral
      // The collateral value is now in 6 decimals (converted from 18)
      const expectedCollateralValue = ethers.parseUnits("20000", 6); // $20,000 with 6 decimals
      
      expect(totalCollateralValue).to.be.closeTo(expectedCollateralValue, 1000);
      expect(totalDebt).to.be.closeTo(ethers.parseUnits("5000", 6), 100);
      expect(healthFactor).to.be.closeTo(40000, 1000); // 400%
    });

    it("Should return correct max borrow amount", async function () {
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      // 10 WETH * $2000 = $20,000 collateral
      // Max borrow at 50% LTV = $10,000
      const expectedMaxBorrow = ethers.parseUnits("10000", 6);
      
      const maxBorrow = await vaultManager.getMaxBorrowAmount(user1.address);
      expect(maxBorrow).to.be.closeTo(expectedMaxBorrow, 1000);
    });

    it("Should return max health factor for positions with no debt", async function () {
      const depositAmount = ethers.parseUnits("10", 18); // 10 WETH
      await mockWETH.connect(user1).approve(await vaultManager.getAddress(), depositAmount);
      await vaultManager.connect(user1).deposit(await mockWETH.getAddress(), depositAmount);
      
      const healthFactor = await vaultManager.getHealthFactor(user1.address);
      expect(healthFactor).to.equal(ethers.MaxUint256);
    });

    it("Should return zero health factor for positions with no collateral", async function () {
      expect(await vaultManager.getHealthFactor(user2.address)).to.equal(0);
    });
  });
});