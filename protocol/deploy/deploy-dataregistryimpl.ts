import { network } from "hardhat";

const { ethers } = await network.create({ network: "localhost" });
if ((await ethers.provider.getNetwork()).chainId !== 31337n) throw Error("Local chain only");
const [, worker] = await ethers.getSigners();
const verifier = await ethers.deployContract("MockRiscZeroVerifier");
await verifier.waitForDeployment();
const registry = await ethers.deployContract("DataRegistryImpl", [
  await verifier.getAddress(), "0x" + "22".repeat(32), "0x" + "11".repeat(32),
  "https://data-api.binance.vision/api/v3/exchangeInfo?symbol=ETHUSDC", worker.address,
]);
await registry.waitForDeployment();
console.log("Local registry", await registry.getAddress(), "transformer", worker.address);
