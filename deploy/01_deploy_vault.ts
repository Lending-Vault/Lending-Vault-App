import { ethers } from "hardhat";
import fs from "fs";
import path from "path";

async function main() {
  console.log("Starting deployment of VaultManager and mock tokens...");

  // Get the deployer account
  const [deployer] = await ethers.getSigners();
  console.log("Deploying contracts with the account:", deployer.address);
  console.log("Account balance:", (await deployer.provider.getBalance(deployer.address)).toString());

  // Get network information
  const network = await ethers.provider.getNetwork();
  const chainId = Number(network.chainId);
  const networkName = network.name;
  
  console.log(`\nDeploying to network: ${networkName} (Chain ID: ${chainId})`);

  // Deploy Mock USDT
  console.log("\nDeploying Mock USDT...");
  const MockERC20 = await ethers.getContractFactory("MockERC20");
  const mockUSDT = await MockERC20.deploy("Mock USDT", "USDT", 6);
  await mockUSDT.waitForDeployment();
  const usdtAddress = await mockUSDT.getAddress();
  console.log("Mock USDT deployed to:", usdtAddress);

  // Deploy Mock WETH
  console.log("\nDeploying Mock WETH...");
  const mockWETH = await MockERC20.deploy("Mock WETH", "WETH", 18);
  await mockWETH.waitForDeployment();
  const wethAddress = await mockWETH.getAddress();
  console.log("Mock WETH deployed to:", wethAddress);

  let ethUsdAddress: string;
  let usdtUsdAddress: string;

  // Handle different chains
  if (chainId === 11155111) {
    // Ethereum Sepolia
    console.log("\nUsing Ethereum Sepolia Chainlink Price Feeds...");
    
    // ETH/USD Price Feed on Ethereum Sepolia
    ethUsdAddress = "0x694AA1769357215DE4FAC081bf1f309aDC325306";
    console.log("ETH/USD Price Feed (Ethereum Sepolia):", ethUsdAddress);
    
    // For USDT/USD, we'll deploy a mock since there might not be a reliable feed
    console.log("\nDeploying Mock USDT/USD Price Feed for Ethereum Sepolia...");
    const MockPriceFeed = await ethers.getContractFactory("MockPriceFeed");
    const usdtUsdPriceFeed = await MockPriceFeed.deploy();
    await usdtUsdPriceFeed.waitForDeployment();
    usdtUsdAddress = await usdtUsdPriceFeed.getAddress();
    await usdtUsdPriceFeed.setPrice(1 * 1e8); // $1 with 8 decimals
    console.log("USDT/USD Price Feed deployed to:", usdtUsdAddress);
  } else {
    // Other chains (including Lisk Sepolia - Chain ID: 4202)
    console.log("\nDeploying Mock Price Feeds for non-Ethereum Sepolia chains...");
    const MockPriceFeed = await ethers.getContractFactory("MockPriceFeed");
    
    // ETH/USD Price Feed ($2000 with 8 decimals)
    const ethUsdPriceFeed = await MockPriceFeed.deploy();
    await ethUsdPriceFeed.waitForDeployment();
    ethUsdAddress = await ethUsdPriceFeed.getAddress();
    await ethUsdPriceFeed.setPrice(2000 * 1e8); // $2000 with 8 decimals
    console.log("ETH/USD Price Feed deployed to:", ethUsdAddress);

    // USDT/USD Price Feed ($1 with 8 decimals)
    const usdtUsdPriceFeed = await MockPriceFeed.deploy();
    await usdtUsdPriceFeed.waitForDeployment();
    usdtUsdAddress = await usdtUsdPriceFeed.getAddress();
    await usdtUsdPriceFeed.setPrice(1 * 1e8); // $1 with 8 decimals
    console.log("USDT/USD Price Feed deployed to:", usdtUsdAddress);
  }

  // Deploy VaultManager
  console.log("\nDeploying VaultManager...");
  const VaultManager = await ethers.getContractFactory("VaultManager");
  const vaultManager = await VaultManager.deploy(
    usdtAddress,
    wethAddress,
    ethUsdAddress,
    usdtUsdAddress
  );
  await vaultManager.waitForDeployment();
  const vaultAddress = await vaultManager.getAddress();
  console.log("VaultManager deployed to:", vaultAddress);

  // Mint some tokens for testing
  console.log("\nMinting tokens for testing...");
  const mintAmount = ethers.parseUnits("1000000", 6); // 1M tokens for USDT
  const wethMintAmount = ethers.parseUnits("1000", 18); // 1000 WETH

  await mockUSDT.mint(deployer.address, mintAmount);
  await mockWETH.mint(deployer.address, wethMintAmount);
  console.log("Minted 1M USDT and 1000 WETH to deployer");

  // Save deployment addresses to network-specific deployments.json
  const deployments = {
    network: networkName,
    chainId: chainId,
    deployer: deployer.address,
    timestamp: new Date().toISOString(),
    contracts: {
      MockUSDT: usdtAddress,
      MockWETH: wethAddress,
      ETHUSDPriceFeed: ethUsdAddress,
      USDTUSDPriceFeed: usdtUsdAddress,
      VaultManager: vaultAddress,
    },
    prices: {
      ETH: 2000,
      USDT: 1,
    },
  };

  // Ensure deployments directory exists
  const deploymentsDir = path.join(__dirname, "../deployments");
  if (!fs.existsSync(deploymentsDir)) {
    fs.mkdirSync(deploymentsDir);
  }

  // Write network-specific deployment information
  const networkFileName = chainId === 11155111 ? "ethereum-sepolia.json" :
                          chainId === 4202 ? "lisk-sepolia.json" :
                          `chain-${chainId}.json`;
  const deploymentFile = path.join(deploymentsDir, networkFileName);
  fs.writeFileSync(deploymentFile, JSON.stringify(deployments, null, 2));
  console.log("\nDeployment information saved to:", deploymentFile);

  // Also save to unified deployment.json
  const unifiedFile = path.join(deploymentsDir, "deployment.json");
  let unifiedDeployments: any = {};
  
  if (fs.existsSync(unifiedFile)) {
    unifiedDeployments = JSON.parse(fs.readFileSync(unifiedFile, "utf8"));
  }
  
  unifiedDeployments[networkName] = deployments;
  fs.writeFileSync(unifiedFile, JSON.stringify(unifiedDeployments, null, 2));
  console.log("Unified deployment information saved to:", unifiedFile);

  // Log summary
  console.log("\n=== Deployment Summary ===");
  console.log("Network:", networkName);
  console.log("Chain ID:", chainId);
  console.log("Deployer:", deployer.address);
  console.log("\nDeployed Contracts:");
  console.log("- Mock USDT:", usdtAddress);
  console.log("- Mock WETH:", wethAddress);
  console.log("- ETH/USD Price Feed:", ethUsdAddress);
  console.log("- USDT/USD Price Feed:", usdtUsdAddress);
  console.log("- VaultManager:", vaultAddress);
  console.log("\nInitial Prices:");
  console.log("- ETH: $2000");
  console.log("- USDT: $1");
}

// We recommend this pattern to be able to use async/await everywhere
// and properly handle errors.
main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });