// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

contract MockPriceFeed {
    uint256 private price;
    uint8 private _decimals;
    int256 private latestAnswer;
    uint256 private latestTimestamp;
    uint256 private latestRound;

    event AnswerUpdated(int256 indexed current, uint256 indexed timestamp, uint256 indexed roundId);

    constructor() {
        _decimals = 8;
        latestTimestamp = block.timestamp;
        latestRound = 1;
    }

    // Sets the price with 8 decimals
    function setPrice(uint256 _price) external {
        price = _price;
        latestAnswer = int256(_price);
        latestTimestamp = block.timestamp;
        latestRound++;
        
        emit AnswerUpdated(latestAnswer, latestTimestamp, latestRound);
    }

    // Gets the latest price data
    function latestRoundData()
        external
        view
        returns (
            uint80 roundId,
            int256 answer,
            uint256 startedAt,
            uint256 updatedAt,
            uint80 answeredInRound
        )
    {
        return (
            uint80(latestRound),
            latestAnswer,
            latestTimestamp,
            latestTimestamp,
            uint80(latestRound)
        );
    }

    function decimals() external view returns (uint8) {
        return _decimals;
    }

    function description() external pure returns (string memory) {
        return "Mock Price Feed";
    }

    function version() external pure returns (uint256) {
        return 1;
    }

    function getPrice() external view returns (uint256) {
        return price;
    }
}