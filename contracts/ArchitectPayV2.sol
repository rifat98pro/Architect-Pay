// SPDX-License-Identifier: MIT
pragma solidity ^0.8.20;

/// @title  ArchitectPay registry
/// @notice An append-only public record of money movements in Architect Pay.
///         The contract never holds, receives or transfers value: every function
///         does nothing but emit an event. Funds move as real USDC and EURC
///         transfers elsewhere, and a failed record can never affect a payment.
/// @dev    Calls are made by each user's own ERC-4337 smart account, so `msg.sender`
///         identifies the acting wallet. Anyone may call these functions; the record
///         is therefore attributable rather than exclusive, and consumers should
///         filter by the sender addresses they care about.
contract ArchitectPayV2 {
    /// @param amount    Minor units of the token: 6 decimals for USDC and EURC.
    /// @param destChain Destination chain key, e.g. "ARC", "BASE".
    event PaymentSent(
        address indexed sender,
        address indexed recipient,
        uint256 amount,
        string  token,
        string  destChain,
        string  label
    );

    /// @param token "USDC", "EURC", or "USDC+EURC" when a run pays both.
    event PayrollRun(
        address indexed sender,
        uint256 totalAmount,
        uint256 employeeCount,
        string  token
    );

    /// @notice A swap keeps value with its owner and changes only its denomination.
    event SwapExecuted(
        address indexed account,
        uint256 amountIn,
        string  tokenIn,
        string  tokenOut
    );

    /// @notice A deposit that has finished consolidating onto the Arc hub.
    event DepositSettled(
        address indexed account,
        uint256 amount,
        string  token,
        string  fromChain
    );

    /// @param source What the fee was charged on: "payment", "payroll", "swap",
    ///               or "withdrawal".
    event FeeCollected(
        address indexed payer,
        uint256 amount,
        string  token,
        string  source
    );

    function recordPayment(
        address recipient,
        uint256 amount,
        string calldata token,
        string calldata destChain,
        string calldata label
    ) external {
        emit PaymentSent(msg.sender, recipient, amount, token, destChain, label);
    }

    function recordPayrollRun(
        uint256 totalAmount,
        uint256 employeeCount,
        string calldata token
    ) external {
        emit PayrollRun(msg.sender, totalAmount, employeeCount, token);
    }

    function recordSwap(
        uint256 amountIn,
        string calldata tokenIn,
        string calldata tokenOut
    ) external {
        emit SwapExecuted(msg.sender, amountIn, tokenIn, tokenOut);
    }

    function recordDeposit(
        uint256 amount,
        string calldata token,
        string calldata fromChain
    ) external {
        emit DepositSettled(msg.sender, amount, token, fromChain);
    }

    function recordFee(
        uint256 amount,
        string calldata token,
        string calldata source
    ) external {
        emit FeeCollected(msg.sender, amount, token, source);
    }
}
