// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

// Publicly reproducible test seal. Never deploy this as a real proof verifier.
contract MockRiscZeroVerifier {
    function verify(bytes calldata seal, bytes32 imageId, bytes32 digest) external pure {
        require(seal.length == 32 && bytes32(seal) == sha256(abi.encodePacked(imageId, digest)),
            "Invalid mock seal");
    }
}
