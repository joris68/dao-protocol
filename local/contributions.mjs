import { concat, sha256 } from 'ethers'
import { chainConfig } from '../protocol/config.ts'
import { sellers } from '../client/src/config.ts'
import { fields, profileRequest } from '../client/src/lib/github.ts'
import { encodeJournal, githubJournal, matchesJournal } from '../client/src/lib/journal.ts'
import { check, matches } from './validation.mjs'

function proof(timestamp, rawData) {
  const journal = githubJournal(timestamp)
  const journalDataAbi = encodeJournal(journal, rawData)
  const journalHash = sha256(journalDataAbi)
  const zkProof = sha256(concat([chainConfig.imageId, journalHash]))
  return { journal, journalDataAbi, journalHash, zkProof }
}

export async function contribute(path, body, profile, vault, chain) {
  check(profile, 'Sign in with GitHub again')
  const rawData = JSON.stringify(profile)
  const presentation = timestamp => vault.prove(timestamp + '|' + rawData)

  switch (path) {
    case '/prove': {
      check(body.url === profileRequest.url && body.method === profileRequest.method, 'Unapproved source')
      const timestamp = Math.floor(Date.now() / 1000)
      return { data: presentation(timestamp), version: 'local', meta: { timestamp } }
    }
    case '/compress-web-proof': {
      const { data, meta } = body.presentation
      check(Number.isSafeInteger(meta.timestamp) && matches(data, presentation(meta.timestamp)))
      check(JSON.stringify(body.extraction?.['response.body']?.jmespath) === JSON.stringify(fields))
      const { journalDataAbi, zkProof } = proof(meta.timestamp, rawData)
      return { data: { journalDataAbi, zkProof } }
    }
    case '/encrypt': {
      check(body.kind === 'raw' && body.data === rawData, 'Expected the GitHub profile')
      const { journal, owner } = body
      check(Number.isSafeInteger(journal?.tlsTimestamp) && journal.tlsTimestamp >= 0)
      const expected = githubJournal(journal.tlsTimestamp)
      check(matchesJournal(journal), 'Unexpected journal')
      return vault.encryptContribution(body.data, expected, chain.seller(owner), chain.domain)
    }
    case '/contributions': {
      const { owner, journal, journalHash, seal, rawCID, signature } = body
      check(sellers.includes(owner) && Number.isSafeInteger(journal.tlsTimestamp))
      await vault.requireFile(rawCID, 'raw', rawData)
      const expected = proof(journal.tlsTimestamp, rawData)
      const valid = matchesJournal(journal) &&
        expected.journalHash === journalHash && expected.zkProof === seal
      // Whitelist the public fields, even for failed transactions.
      return chain.submit({ owner, journal: expected.journal, journalHash: expected.journalHash, rawCID },
        valid ? seal : '0x', typeof signature === 'string' && /^0x[0-9a-f]{130}$/i.test(signature) ? signature : '0x')
    }
    default: throw Error('Unknown action')
  }
}
