// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

interface IRiscZeroVerifier {
    function verify(bytes calldata seal, bytes32 imageId, bytes32 journalDigest) external view;
}
