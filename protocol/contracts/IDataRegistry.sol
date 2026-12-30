// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

interface IDataRegistry {
    enum FileStatus { Failed, Contributed, Finished }

    struct File {
        string rawCID;
        string transformedCID;
        FileStatus status;
        bytes32 sourceUrl;
        uint256 tlsTimestamp;
        bytes32 journalHash;
    }

    struct JournalData {
        bytes32 notaryKeyFingerprint;
        string method;
        string url;
        uint256 tlsTimestamp;
        bytes32 extractionHash;
    }

    event ContributionSubmitted(address indexed owner, uint256 indexed index, FileStatus status);
    event ContributionVerified(address indexed owner, uint256 indexed index, string rawCID);
    event TransformationSubmitted(
        address indexed owner, uint256 indexed index, string transformedCID, string databaseCID
    );

    function submitContribution(
        bytes32 journalHash, JournalData calldata journal, bytes calldata seal, string calldata rawCID,
        bytes calldata signature
    ) external;

    function submitTransformation(
        address owner, uint256 index, string calldata transformedCID,
        string calldata previousCID, string calldata nextCID
    ) external;
}
