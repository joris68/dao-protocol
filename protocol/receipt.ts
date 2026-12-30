import { AbiCoder, keccak256 } from 'ethers'

export const receiptTypes = {
  EncryptionReceipt: [
    { name: 'seller', type: 'address' },
    { name: 'journalHash', type: 'bytes32' },
    { name: 'metadataHash', type: 'bytes32' },
    { name: 'rawCID', type: 'string' },
  ],
}

export function receiptDomain(chainId: bigint, verifyingContract: string) {
  return { name: 'DataRegistry', version: '1', chainId, verifyingContract }
}

// One tuple, matching Solidity's abi.encode(journal) including its dynamic strings.
export function metadataHash(journal: object) {
  const tuple = 'tuple(bytes32 notaryKeyFingerprint,string method,string url,uint256 tlsTimestamp,bytes32 extractionHash)'
  return keccak256(AbiCoder.defaultAbiCoder().encode([tuple], [journal]))
}
