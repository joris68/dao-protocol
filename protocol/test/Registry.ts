import { expect } from "chai";
import { network } from "hardhat";

const { ethers } = await network.create();

describe("Local registry", function () {
  it("rejects bad proofs, allows a retry and requires a fresh authorized transformation", async () => {
    const [seller, worker] = await ethers.getSigners();
    const verifier = await ethers.deployContract("MockRiscZeroVerifier");
    await verifier.waitForDeployment();
    const image = "0x" + "22".repeat(32);
    const notary = "0x" + "11".repeat(32);
    const url = "https://data-api.binance.vision/api/v3/exchangeInfo?symbol=ETHUSDC";
    const contract = await ethers.deployContract("DataRegistryImpl",
      [await verifier.getAddress(), image, notary, url, worker.address]);
    await contract.waitForDeployment();
    const journal = [notary, "GET", url, 123, ethers.id("timezone")];
    const digest = ethers.sha256(ethers.AbiCoder.defaultAbiCoder().encode(
      ["bytes32", "string", "string", "uint256", "bytes32", "string"],
      [...journal, JSON.stringify({timezone: "UTC"})]));
    const seal = ethers.sha256(ethers.concat([image, digest]));
    await expect(contract.submitContribution(digest, journal, "0x", "raw"))
      .to.emit(contract, "ContributionSubmitted").withArgs(seller.address, 0, 0);
    await expect(contract.submitContribution(digest, journal, seal, "raw"))
      .to.emit(contract, "ContributionVerified").withArgs(seller.address, 1, "raw");
    await expect(contract.submitContribution(digest, journal, seal, "raw"))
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
