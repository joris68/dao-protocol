// SPDX-License-Identifier: UNLICENSED
pragma solidity ^0.8.28;

import {ECDSA} from "@openzeppelin/contracts/utils/cryptography/ECDSA.sol";
import {EIP712} from "@openzeppelin/contracts/utils/cryptography/EIP712.sol";
import {IDataRegistry} from "./IDataRegistry.sol";

interface IRiscZeroVerifier {
    function verify(bytes calldata seal, bytes32 imageId, bytes32 journalDigest) external view;
}

contract DataRegistryImpl is IDataRegistry, EIP712 {
    bytes32 private constant RECEIPT_TYPEHASH = keccak256(
        "EncryptionReceipt(address seller,bytes32 journalHash,bytes32 metadataHash,string rawCID)"
    );
    address public immutable encryptionSigner;
    mapping(address => File[]) public fileAssets;
    mapping(address => bool) public hasContributed;
    IRiscZeroVerifier public immutable VERIFIER;
    bytes32 public immutable IMAGE_ID;
    bytes32 public immutable EXPECTED_NOTARY_KEY_FINGERPRINT;
    bytes32 public immutable validUrlHash;
    address public immutable transformer;
    string public databaseCID;

    error InvalidConfiguration();
    error DuplicateSource();
    error Unauthorized();
    error InvalidState();
    error StaleDatabase();
    error EmptyCID();

    constructor(address verifier, bytes32 image, bytes32 notary, string memory url, address worker,
                address signer) EIP712("DataRegistry", "1") {
        if (verifier.code.length == 0 || worker == address(0) || signer == address(0) || bytes(url).length == 0)
            revert InvalidConfiguration();
        VERIFIER = IRiscZeroVerifier(verifier);
        IMAGE_ID = image;
        EXPECTED_NOTARY_KEY_FINGERPRINT = notary;
        validUrlHash = keccak256(bytes(url));
        transformer = worker;
        encryptionSigner = signer;
    }

    function getFilesForAddres(address owner) external view returns (File[] memory) {
        return fileAssets[owner];
    }

    function validReceipt(bytes32 journalHash, JournalData calldata journal, string calldata rawCID,
                          bytes calldata signature) private view returns (bool) {
        bytes32 structHash = keccak256(abi.encode(
            RECEIPT_TYPEHASH, msg.sender, journalHash, keccak256(abi.encode(journal)), keccak256(bytes(rawCID))
        ));
        (address signer, ECDSA.RecoverError err,) = ECDSA.tryRecover(_hashTypedDataV4(structHash), signature);
        return err == ECDSA.RecoverError.NoError && signer == encryptionSigner;
    }

    function submitContribution(
        bytes32 journalHash, JournalData calldata journal, bytes calldata seal, string calldata rawCID,
        bytes calldata signature
    ) external override {
        if (bytes(rawCID).length == 0) revert EmptyCID();
        // This deployment supports one approved source per seller.
        if (hasContributed[msg.sender]) revert DuplicateSource();
        bytes32 source = keccak256(bytes(journal.url));
        FileStatus status = FileStatus.Failed;
        if (source == validUrlHash && journal.notaryKeyFingerprint == EXPECTED_NOTARY_KEY_FINGERPRINT
            && keccak256(bytes(journal.method)) == keccak256("GET")
            && validReceipt(journalHash, journal, rawCID, signature)) {
            try VERIFIER.verify(seal, IMAGE_ID, journalHash) {
                status = FileStatus.Contributed;
                hasContributed[msg.sender] = true;
            } catch {}
        }
        uint256 index = fileAssets[msg.sender].length;
        fileAssets[msg.sender].push(File(rawCID, "", status, source, journal.tlsTimestamp, journalHash));
        emit ContributionSubmitted(msg.sender, index, status);
        if (status == FileStatus.Contributed) emit ContributionVerified(msg.sender, index, rawCID);
    }

    function submitTransformation(
        address owner, uint256 index, string calldata transformedCID,
        string calldata previousCID, string calldata nextCID
    ) external override {
        if (msg.sender != transformer) revert Unauthorized();
        File storage asset = fileAssets[owner][index];
        if (asset.status != FileStatus.Contributed) revert InvalidState();
        if (keccak256(bytes(previousCID)) != keccak256(bytes(databaseCID))) revert StaleDatabase();
        if (bytes(transformedCID).length == 0 || bytes(nextCID).length == 0) revert EmptyCID();
        asset.transformedCID = transformedCID;
        databaseCID = nextCID;
        asset.status = FileStatus.Finished;
        emit TransformationSubmitted(owner, index, transformedCID, nextCID);
    }
}
