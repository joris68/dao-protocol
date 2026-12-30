import { receiptDomain } from '../protocol/receipt.ts'
import { chainConfig } from "../protocol/config.ts"
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { check } from './validation.mjs'
import { fingerprint, source } from '../client/src/lib/github.ts'
import { sellers } from '../client/src/config.ts'

// Each restart creates an isolated EVM. Replay only public transactions to
// rebuild the contract and event index from the Docker volume.
export async function registry(dir, encryptionSigner) {
  const file = resolve(dir, 'transactions.json')
  const cwd = process.cwd()
  process.chdir(new URL('../protocol/', import.meta.url).pathname)
  const { network } = await import('hardhat')
  const { ethers } = await network.create({ network: chainConfig.network })
  process.chdir(cwd)
  const [worker, ...accounts] = await ethers.getSigners()
  const verifier = await ethers.deployContract('MockRiscZeroVerifier')
  await verifier.waitForDeployment()
  const registry = await ethers.deployContract('DataRegistryImpl', [
    await verifier.getAddress(), chainConfig.imageId, fingerprint, source, worker.address, encryptionSigner,
  ])
  await registry.waitForDeployment()
  const state = { assets: [], events: [], databaseCID: '' }
  const history = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : []

  async function apply(tx) {
    let asset, receipt, type
    if (tx.action === 'submit') {
      const { owner, journal, journalHash, rawCID } = tx.input
      const account = accounts[sellers.indexOf(owner)]
      check(!await registry.hasContributed(account.address), 'Source already contributed by this seller')
      const pending = await registry.connect(account).submitContribution(journalHash, journal, tx.seal, rawCID, tx.signature)
      receipt = await pending.wait()
      const submitted = receipt.logs.find(log => log.fragment?.name === 'ContributionSubmitted')
      const verified = receipt.logs.some(log => log.fragment?.name === 'ContributionVerified')
      type = verified ? 'ContributionVerified' : 'ContributionFailed'
      asset = { ...tx.input, id: state.assets.length, index: Number(submitted.args.index),
        account: account.address, transformedCID: '', status: verified ? 'Contributed' : 'Failed' }
    } else {
      const { id, transformedCID, previousCID, databaseCID } = tx.input
      const original = state.assets[id]
      check(original?.status === 'Contributed', 'Asset is not pending')
      check(previousCID === state.databaseCID, 'Database has changed')
      const pending = await registry.submitTransformation(original.account, original.index,
        transformedCID, previousCID, databaseCID)
      receipt = await pending.wait()
      type = 'TransformationSubmitted'
      state.databaseCID = await registry.databaseCID()
      asset = { ...original, transformedCID, status: 'Finished' }
    }
    state.assets[asset.id] = asset
    state.events.push({ block: receipt.blockNumber, type, id: asset.id, owner: asset.owner })
    return asset
  }

  for (const tx of history) await apply(tx)
  let queue = Promise.resolve()
  function mine(tx) {
    const result = queue.then(async () => {
      const asset = await apply(tx)
      history.push(tx)
      writeFileSync(file + '.tmp', JSON.stringify(history))
      renameSync(file + '.tmp', file)
      return asset
    })
    queue = result.catch(() => {})
    return result
  }
  return {
    state,
    domain: receiptDomain((await ethers.provider.getNetwork()).chainId, await registry.getAddress()),
    seller(owner) {
      const account = accounts[sellers.indexOf(owner)]
      check(account, 'Unknown seller')
      return account.address
    },
    submit(input, seal, signature) { return mine({ action: 'submit', input, seal, signature }) },
    finish(input) { return mine({ action: 'finish', input }) },
  }
}
