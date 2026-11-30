import type { HardhatUserConfig } from "hardhat/config";
import hardhatViem from "@nomicfoundation/hardhat-viem";
import nodeTestRunner from "@nomicfoundation/hardhat-node-test-runner";
import networkHelpers from "@nomicfoundation/hardhat-network-helpers";

const compiler = {
  version: "0.8.28",
  preferWasm: true,
  settings: { optimizer: { enabled: true, runs: 200 }, evmVersion: "cancun" },
};

export default {
  plugins: [hardhatViem, nodeTestRunner, networkHelpers],
  paths: { tests: { nodejs: "./tests" } },
  solidity: { profiles: { default: compiler, production: compiler } },
  networks: {
    hardhatMainnet: { type: "edr-simulated", chainType: "l1" },
    sepolia: {
      type: "http",
      chainType: "l1",
      chainId: 11155111,
      url: process.env.SEPOLIA_RPC_URL || "https://ethereum-sepolia-rpc.publicnode.com",
      accounts: process.env.DEPLOYER_PRIVATE_KEY ? [process.env.DEPLOYER_PRIVATE_KEY] : [],
    },
  },
} satisfies HardhatUserConfig;
