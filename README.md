# LendVault - Decentralized Lending Protocol

LendVault is a decentralized lending protocol smart contract that allows users to borrow stablecoins (USDT/USDC) against crypto collateral with a fixed 8% APR interest rate.

## Features

- Fixed 8% APR interest rate
- User-customizable liquidation thresholds (120% - 200%)
- Decentralized price feeds using Chainlink oracles
- No owner control - fully decentralized
- Custom error handling for gas efficiency
- Support for Ethereum Sepolia and Lisk Sepolia testnets

## Project Structure

```
Lending-Vault/
├── contracts/
│   ├── VaultManager.sol      # Main lending protocol contract
│   └── interfaces/
│       └── AggregatorV3Interface.sol  # Chainlink price feed interface
├── scripts/
│   └── deploy.js             # Deployment script
├── test/
│   └── VaultManager.test.ts  # Test suite
├── hardhat.config.js         # Hardhat configuration
├── tsconfig.json            # TypeScript configuration
└── package.json             # Project dependencies
```

## Contract Details

### Custom Errors

The contract implements custom errors for gas efficiency:

- `InsufficientCollateral()` - When user tries to borrow more than allowed
- `InvalidAmount()` - When amount is zero or invalid
- `InsufficientDebt()` - When repayment amount exceeds debt
- `PositionNotLiquidatable()` - When trying to liquidate healthy position
- `BelowMinimumHealth()` - When withdrawal would break health factor
- `NoDebtToRepay()` - When user has no outstanding debt
- `ZeroAddress()` - When address parameter is zero
- `PriceCannotBeZero()` - For oracle price updates
- `UnauthorizedCaller()` - For owner-only functions

### Core Constants

- `INTEREST_RATE = 800` (8% in basis points)
- `DEFAULT_LIQUIDATION_THRESHOLD = 15000` (150%)
- `MIN_LIQUIDATION_THRESHOLD = 12000` (120%)
- `MAX_LIQUIDATION_THRESHOLD = 20000` (200%)
- `LTV_RATIO = 5000` (50%)
- `LIQUIDATION_PENALTY = 1000` (10%)
- `LIQUIDATOR_REWARD = 500` (5%)
- `PROTOCOL_FEE = 500` (5%)
- `DUST_THRESHOLD = 1e15` (0.001 USDT minimum)
- `ROUNDING_PRECISION = 1e15` (round to nearest 0.001 USDT)

### Key Functions

#### deposit(address token, uint256 amount)
Deposit collateral tokens:
- Uses nonReentrant modifier for security
- Validates amount > 0 (uses InvalidAmount error)
- Validates token != address(0) (uses ZeroAddress error)
- Uses SafeERC20.safeTransferFrom to transfer tokens from user to contract
- Updates collateral[msg.sender][token] += amount
- Emits Deposited(address user, address token, uint256 amount)

#### borrow(uint256 amount)
Borrow stablecoins against collateral:
- Uses nonReentrant modifier for security
- Validates amount > 0 (uses InvalidAmount error)
- Calculates collateral value in USD using Chainlink price feeds
- Calculates max borrow: maxBorrow = (collateralValue × LTV_RATIO) / BASIS_POINTS
- Calculates current total debt using calculateTotalDebt(msg.sender)
- Validates: (principal[msg.sender][stablecoin] + amount) <= maxBorrow (uses InsufficientCollateral error)
- Updates principal[msg.sender][stablecoin] += amount
- Sets lastBorrowTime[msg.sender] = block.timestamp
- Transfers stablecoin to user using SafeERC20.safeTransfer
- Emits Borrowed(address user, uint256 amount, uint256 timestamp)

#### repay(uint256 amount)
Repay outstanding debt:
- Uses nonReentrant modifier for security
- Validates amount > 0 (uses InvalidAmount error)
- Calculates total debt = calculateTotalDebt(msg.sender)
- Validates total debt > 0 (uses NoDebtToRepay error)
- Validates amount <= total debt (uses InsufficientDebt error)
- Transfers stablecoin from user to contract using SafeERC20.safeTransferFrom
- Updates principal[msg.sender][stablecoin] -= amount
- If fully repaid, resets lastBorrowTime[msg.sender] = 0
- Emits Repaid(address user, uint256 amount, uint256 remainingDebt)

#### withdraw(address token, uint256 amount)
Withdraw collateral tokens:
- Uses nonReentrant modifier for security
- Validates amount > 0 (uses InvalidAmount error)
- Validates amount <= collateral[msg.sender][token] (uses InsufficientCollateral error)
- Calculates total debt = calculateTotalDebt(msg.sender)
- If debt > 0, calculates health factor and validates it's above liquidation threshold
- Updates collateral[msg.sender][token] -= amount
- Transfers tokens to user using SafeERC20.safeTransfer
- Emits Withdrawn(address user, address token, uint256 amount)

#### getHealthFactor(address user)
Calculate health factor for a user:
- Calculates total debt = calculateTotalDebt(user)
- If debt == 0, returns type(uint256).max (healthy)
- Calculates collateral value using Chainlink price feeds
- Returns: (collateralValue × BASIS_POINTS) / totalDebt
- Returns health factor as a percentage (150% = 15000)

#### liquidate(address user)
Liquidate an unhealthy position:
- Uses nonReentrant modifier for security
- Calculates health factor = getHealthFactor(user)
- Gets user's liquidation threshold = getUserLiquidationThreshold(user)
- Validates health factor < liquidation threshold (uses PositionNotLiquidatable error)
- Calculates total debt, liquidation penalty, liquidator reward, and protocol fee
- Transfers collateral to liquidator and protocol
- Resets user's position: principal[user][stablecoin] = 0, lastBorrowTime[user] = 0
- Emits Liquidated(address user, address liquidator, uint256 debtCovered, uint256 collateralSeized)

#### calculateTotalDebt(address user)
Calculates the total debt including interest for a user:
- Takes user address as parameter
- Calculates: principal + (principal × INTEREST_RATE × timeElapsed) / (BASIS_POINTS × 365 days)
- Time elapsed = block.timestamp - lastBorrowTime[user]
- Returns total debt including 8% APR interest accrued

#### setUserLiquidationThreshold(uint256 newThreshold)
Allows users to set their own liquidation percentage:
- Parameters: uint256 newThreshold
- Validates: newThreshold must be between MIN_LIQUIDATION_THRESHOLD (120%) and MAX_LIQUIDATION_THRESHOLD (200%)
- Updates userLiquidationThreshold[msg.sender] = newThreshold
- Emits event: LiquidationThresholdUpdated(address user, uint256 newThreshold)

#### getUserLiquidationThreshold(address user)
Helper function that returns user's threshold or DEFAULT_LIQUIDATION_THRESHOLD if not set

#### setPrice(address token, uint256 price)
Set token price for non-oracle tokens:
- Validates price > 0 (uses PriceCannotBeZero error)
- Validates token != address(0) (uses ZeroAddress error)
- Updates tokenPrices[token] = price
- Emits PriceUpdated(address token, uint256 newPrice)

#### getPrice(address token)
Get token price in USD (8 decimals):
- Returns tokenPrices[token] for manually set prices
- Returns Chainlink oracle prices for ETH and USDT

## Installation

1. Clone the repository
2. Install dependencies:
   ```bash
   npm install
   ```

## Usage

### Compile Contracts
```bash
npm run compile
```

### Run Tests
```bash
npm run test
```

### Deploy to Hardhat Network
```bash
npm run deploy
```

### Deploy to Sepolia Testnet
```bash
npm run deploy:sepolia
```

### Deploy to Lisk Sepolia Testnet
```bash
npm run deploy:lisk
```

## Environment Variables

Create a `.env` file with the following variables:

```bash
# Lisk Sepolia Configuration
LISK_SEPOLIA_RPC_URL=https://rpc.sepolia-api.lisk.com

# Private Key (replace with your actual private key)
# WARNING: Never commit your real private key to version control
PRIVATE_KEY=your_private_key_here

# Ethereum Sepolia Configuration (optional)
SEPOLIA_RPC_URL=https://sepolia.infura.io/v3/9aa3d95b3bc440fa88ea12eaa4456161
```

## Network Configuration

The contract is configured for:

- **Ethereum Sepolia** (Chain ID: 11155111)
- **Lisk Sepolia** (Chain ID: 4202)

## Technical Implementation

- Solidity version: ^0.8.20
- OpenZeppelin contracts v5.0.0
- Chainlink price feeds for decentralized oracle data
- ReentrancyGuard for security
- SafeERC20 for token interactions

## Security Considerations

- No owner control - fully decentralized
- All prices from Chainlink oracles (no manual price updates)
- Custom errors for gas efficiency
- Reentrancy protection
- Input validation for all user inputs

## Future Development

The contract is designed to be extended with additional features:

- Multiple collateral types support
- Variable interest rates
- Governance mechanisms
- Insurance fund integration
- Yield farming integration

## License

MIT License