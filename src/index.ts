import { Connection, PublicKey, Logs, Commitment, ParsedTransactionWithMeta, PartiallyDecodedInstruction } from "@solana/web3.js";
import { TOKEN_2022_PROGRAM_ID, getTokenMetadata } from '@solana/spl-token';

require("dotenv").config();

const { RPC_API_URL } = process.env;

const PUMP_FUN_PROGRAM_ID = new PublicKey("6EF8rrecthR5Dkzon8Nwu78hRvfCKubJ14M5uBEwF6P");

const RPC_URL = RPC_API_URL as string; 
const connection = new Connection(RPC_URL, {
  wsEndpoint: RPC_URL.replace("https", "wss"),
  commitment: "confirmed" as Commitment,
});

const delay = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

const tokenData: { [mint: string]: { name?: string; symbol?: string; uri?: string; buys: number; volume: number; creator: string; history: { time: number; volume: number }[] } } = {};

async function fetchMetadataWithRetry(mint: PublicKey, maxRetries: number = 3, retryDelay: number = 2000): Promise<{ name?: string; symbol?: string; uri?: string } | null> {
  for (let attempt = 1; attempt <= maxRetries; attempt++) {
    try {
      const metadata = await getTokenMetadata(connection, mint, "confirmed", TOKEN_2022_PROGRAM_ID);
      if (metadata) {
        return {
          name: metadata.name || "N/A",
          symbol: metadata.symbol || "N/A",
          uri: metadata.uri || "N/A",
        };
      }
      console.log(`⚠️Unable to find metadata for mint: ${mint.toBase58()} (Retry ${attempt}/${maxRetries})`);
      if (attempt < maxRetries) await delay(retryDelay);
    } catch (e: any) {
      if (attempt < maxRetries) await delay(retryDelay);
    }
  }
  return null;
}

async function main() {
  console.log("🚀 Connect to Solana and listen pump.fun...");

  connection.onLogs(
    PUMP_FUN_PROGRAM_ID,
    async (log: Logs) => {
      await delay(1000);

      if (!log.logs.some((l) => l.startsWith("Program log: Instruction: Create"))) return;

      let tx: ParsedTransactionWithMeta | null = null;
      try {
        tx = await connection.getParsedTransaction(log.signature, {
          commitment: "confirmed",
          maxSupportedTransactionVersion: 0,
        });
      } catch (e: any) {
        return;
      }

      if (!tx) {
        console.log("⚠️ Transaction skipped:", log.signature, "Reason: transaction not found");
        return;
      }

      const createIx = tx.transaction.message.instructions.find(
        (ix) => (ix as PartiallyDecodedInstruction).programId.equals(PUMP_FUN_PROGRAM_ID)
      ) as PartiallyDecodedInstruction;

      if (!createIx) {
        return;
      }

      if (createIx.accounts.length < 5) {
        console.log("⚠️ Transaction skipped:", log.signature, "Reason: insufficient accounts", createIx.accounts.length);
        console.log("Accounts:", createIx.accounts.map(acc => acc.toBase58()));
        return;
      }

      const mint = createIx.accounts[1]?.toBase58();
      const creator = createIx.accounts[createIx.accounts.length - 1]?.toBase58();
      if (!mint || !creator) {
        console.log("⚠️ Transaction skipped::", log.signature, "Reason: unable to retrieve mint or creator");
        console.log("Accounts:", createIx.accounts.map(acc => acc.toBase58()));
        return;
      }

      if (mint === PUMP_FUN_PROGRAM_ID.toBase58()) {
        console.log("⚠️ Transaction skipped:", log.signature, "Reason: mint matches the program address pump.fun");
        console.log("Accounts:", createIx.accounts.map(acc => acc.toBase58()));
        return;
      }

      let newToken: { mint: string; name?: string; symbol?: string; uri?: string } = { mint };
      const metadata = await fetchMetadataWithRetry(new PublicKey(mint));
      if (metadata) {
        newToken = { ...newToken, ...metadata };
      }

      console.log("🆕 New token on pump.fun:");
      console.log("Tx Signature:", log.signature);
      console.log("Mint:", newToken.mint);
      console.log("Name:", newToken.name || "N/A");
      console.log("Symbol:", newToken.symbol || "N/A");
      console.log("URI:", newToken.uri || "N/A");
      console.log("Creator:", creator);
      console.log("Accounts:", createIx.accounts.map(acc => acc.toBase58()));
      console.log("--------------------------");

      tokenData[mint] = {
        name: newToken.name,
        symbol: newToken.symbol,
        uri: newToken.uri,
        buys: 0,
        volume: 0,
        creator,
        history: [],
      };
    },
    "confirmed"
  );
}

main().catch((e: any) => console.error("Error in main:", e.message || e));