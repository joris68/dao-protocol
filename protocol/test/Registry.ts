import { expect } from "chai";
import { metadataHash, receiptDomain, receiptTypes } from "../receipt.ts";
import { network } from "hardhat";

const { ethers } = await network.create();

describe("Local registry", function () {
  it("rejects bad proofs, allows a retry and requires a fresh authorized transformation", async () => {
    const [seller, worker, signer, other] = await ethers.getSigners();
    const verifier = await ethers.deployContract("MockRiscZeroVerifier");
    await verifier.waitForDeployment();
    const image = "0x" + "22".repeat(32);
    const notary = "0x" + "11".repeat(32);
    const url = "https://api.github.com/user";
    const contract = await ethers.deployContract("DataRegistryImpl",
      [await verifier.getAddress(), image, notary, url, worker.address, signer.address]);
    await contract.waitForDeployment();
    const journal = [notary, "GET", url, 123, ethers.id("public_repos")];
    const digest = ethers.sha256(ethers.AbiCoder.defaultAbiCoder().encode(
      ["bytes32", "string", "string", "uint256", "bytes32", "string"],
      [...journal, JSON.stringify({public_repos: 42})]));
    const seal = ethers.sha256(ethers.concat([image, digest]));
    const domain = receiptDomain((await ethers.provider.getNetwork()).chainId, await contract.getAddress());
    const message = { seller: seller.address, journalHash: digest, metadataHash: metadataHash(journal), rawCID: "raw" };
    const signature = await signer.signTypedData(domain, receiptTypes, message);

    // Every case has a valid mock proof. Only the encryption receipt fails.
    const alternate = await ethers.getContractAt("DataRegistryImpl", await contract.getAddress(), other);
    const otherMessage = { ...message, seller: other.address };
    const otherSignature = await signer.signTypedData(domain, receiptTypes, otherMessage);
    const otherDigest = ethers.id("different journal");
    const otherSeal = ethers.sha256(ethers.concat([image, otherDigest]));
    const invalid = [
      [digest, journal, seal, "different CID", otherSignature],
      [digest, [...journal.slice(0, 3), 124, journal[4]], seal, "raw", otherSignature],
      [digest, [...journal.slice(0, 4), ethers.id("followers")], seal, "raw", otherSignature],
      [otherDigest, journal, otherSeal, "raw", otherSignature],
      [digest, journal, seal, "raw", signature],
      [digest, journal, seal, "raw", "0x"],
      [digest, journal, seal, "raw", await worker.signTypedData(domain, receiptTypes, otherMessage)],
      [digest, journal, seal, "raw", await signer.signTypedData(
        { ...domain, chainId: domain.chainId + 1n }, receiptTypes, otherMessage)],
      [digest, journal, seal, "raw", await signer.signTypedData(
        { ...domain, verifyingContract: worker.address }, receiptTypes, otherMessage)],
    ] as const;
    for (const [index, args] of invalid.entries()) {
      await expect(alternate.submitContribution(...args))
        .to.emit(contract, "ContributionSubmitted").withArgs(other.address, index, 0);
    }
    expect(await contract.hasContributed(other.address)).to.equal(false);

    await expect(contract.submitContribution(digest, journal, "0x", "raw", signature))
      .to.emit(contract, "ContributionSubmitted").withArgs(seller.address, 0, 0);
    await expect(contract.submitContribution(digest, journal, seal, "raw", signature))
      .to.emit(contract, "ContributionVerified").withArgs(seller.address, 1, "raw");
    await expect(contract.submitContribution(digest, journal, seal, "raw", signature))
      .to.be.revertedWithCustomError(contract, "DuplicateSource");
    const args = [seller.address, 1, "records", "", "database"] as const;
    await expect(contract.submitTransformation(...args)).to.be.revertedWithCustomError(contract, "Unauthorized");
    const authorized = await ethers.getContractAt("DataRegistryImpl", await contract.getAddress(), worker);
    await expect(authorized.submitTransformation(seller.address, 1, "records", "old", "database"))
      .to.be.revertedWithCustomError(contract, "StaleDatabase");
    await authorized.submitTransformation(...args);
    expect(await contract.databaseCID()).to.equal("database");
    expect((await contract.fileAssets(seller.address, 1)).status).to.equal(2n);
    await expect(authorized.submitTransformation(...args)).to.be.revertedWithCustomError(contract, "InvalidState");
  });
});
