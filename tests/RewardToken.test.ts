import { describe, expect, it, vi, beforeEach } from "vitest";

// Interfaces for type safety
interface ClarityResponse<T> {
  ok: boolean;
  value: T | number; // number for error codes
}

interface MintRecord {
  minter: string;
  amount: number;
  recipient: string;
  metadata: string;
  timestamp: number;
}

interface ContractState {
  balances: Map<string, number>;
  minters: Map<string, boolean>;
  blacklisted: Map<string, boolean>;
  mintRecords: Map<number, MintRecord>;
  totalSupply: number;
  paused: boolean;
  admin: string;
  governance: string;
  mintCounter: number;
  maxMetadataLen: number;
}

// Mock contract implementation
class RewardTokenMock {
  private state: ContractState = {
    balances: new Map(),
    minters: new Map([["deployer", true]]),
    blacklisted: new Map(),
    mintRecords: new Map(),
    totalSupply: 0,
    paused: false,
    admin: "deployer",
    governance: "deployer",
    mintCounter: 0,
    maxMetadataLen: 500,
  };

  private ERR_OWNER_ONLY = 100;
  private ERR_UNAUTHORIZED = 101;
  private ERR_PAUSED = 102;
  private ERR_INVALID_AMOUNT = 103;
  private ERR_INVALID_RECIPIENT = 104;
  private ERR_INVALID_MINTER = 105;
  private ERR_ALREADY_REGISTERED = 106;
  private ERR_METADATA_TOO_LONG = 107;
  private ERR_BLACKLISTED = 108;
  private ERR_MAX_SUPPLY_EXCEEDED = 109;
  private ERR_TRANSFER_FAILED = 110;

  getName(): ClarityResponse<string> {
    return { ok: true, value: "VOLToken" };
  }

  getSymbol(): ClarityResponse<string> {
    return { ok: true, value: "VOL" };
  }

  getDecimals(): ClarityResponse<number> {
    return { ok: true, value: 6 };
  }

  getTotalSupply(): ClarityResponse<number> {
    return { ok: true, value: this.state.totalSupply };
  }

  getBalance(account: string): ClarityResponse<number> {
    return { ok: true, value: this.state.balances.get(account) ?? 0 };
  }

  getMintRecord(recordId: number): ClarityResponse<MintRecord | null> {
    return { ok: true, value: this.state.mintRecords.get(recordId) ?? null };
  }

  isMinter(account: string): ClarityResponse<boolean> {
    return { ok: true, value: this.state.minters.get(account) ?? false };
  }

  isPaused(): ClarityResponse<boolean> {
    return { ok: true, value: this.state.paused };
  }

  getAdmin(): ClarityResponse<string> {
    return { ok: true, value: this.state.admin };
  }

  getGovernance(): ClarityResponse<string> {
    return { ok: true, value: this.state.governance };
  }

  isBlacklisted(account: string): ClarityResponse<boolean> {
    return { ok: true, value: this.state.blacklisted.get(account) ?? false };
  }

  getMaxMetadataLen(): ClarityResponse<number> {
    return { ok: true, value: this.state.maxMetadataLen };
  }

  setAdmin(caller: string, newAdmin: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin) {
      return { ok: false, value: this.ERR_OWNER_ONLY };
    }
    this.state.admin = newAdmin;
    return { ok: true, value: true };
  }

  setGovernance(caller: string, newGovernance: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin) {
      return { ok: false, value: this.ERR_OWNER_ONLY };
    }
    this.state.governance = newGovernance;
    return { ok: true, value: true };
  }

  pause(caller: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin && caller !== this.state.governance) {
      return { ok: false, value: this.ERR_OWNER_ONLY };
    }
    this.state.paused = true;
    return { ok: true, value: true };
  }

  unpause(caller: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin && caller !== this.state.governance) {
      return { ok: false, value: this.ERR_OWNER_ONLY };
    }
    this.state.paused = false;
    return { ok: true, value: true };
  }

  addMinter(caller: string, newMinter: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin && caller !== this.state.governance) {
      return { ok: false, value: this.ERR_OWNER_ONLY };
    }
    if (this.state.minters.has(newMinter)) {
      return { ok: false, value: this.ERR_ALREADY_REGISTERED };
    }
    this.state.minters.set(newMinter, true);
    return { ok: true, value: true };
  }

  removeMinter(caller: string, minter: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin && caller !== this.state.governance) {
      return { ok: false, value: this.ERR_OWNER_ONLY };
    }
    this.state.minters.set(minter, false);
    return { ok: true, value: true };
  }

  mint(caller: string, amount: number, recipient: string, metadata: string): ClarityResponse<number> {
    if (this.state.paused) {
      return { ok: false, value: this.ERR_PAUSED };
    }
    if (!this.state.minters.get(caller)) {
      return { ok: false, value: this.ERR_INVALID_MINTER };
    }
    if (amount <= 0) {
      return { ok: false, value: this.ERR_INVALID_AMOUNT };
    }
    if (recipient === "deployer") { // Example invalid
      return { ok: false, value: this.ERR_INVALID_RECIPIENT };
    }
    if (metadata.length > this.state.maxMetadataLen) {
      return { ok: false, value: this.ERR_METADATA_TOO_LONG };
    }
    if (this.state.blacklisted.get(recipient)) {
      return { ok: false, value: this.ERR_BLACKLISTED };
    }
    const newTotal = this.state.totalSupply + amount;
    if (newTotal > 1000000000) { // Max supply
      return { ok: false, value: this.ERR_MAX_SUPPLY_EXCEEDED };
    }
    const currentBalance = this.state.balances.get(recipient) ?? 0;
    this.state.balances.set(recipient, currentBalance + amount);
    this.state.totalSupply = newTotal;
    const recordId = this.state.mintCounter + 1;
    this.state.mintRecords.set(recordId, {
      minter: caller,
      amount,
      recipient,
      metadata,
      timestamp: Date.now(),
    });
    this.state.mintCounter = recordId;
    return { ok: true, value: recordId };
  }

  transfer(caller: string, amount: number, recipient: string): ClarityResponse<boolean> {
    if (this.state.paused) {
      return { ok: false, value: this.ERR_PAUSED };
    }
    if (amount <= 0) {
      return { ok: false, value: this.ERR_INVALID_AMOUNT };
    }
    if (this.state.blacklisted.get(caller) || this.state.blacklisted.get(recipient)) {
      return { ok: false, value: this.ERR_BLACKLISTED };
    }
    const senderBalance = this.state.balances.get(caller) ?? 0;
    if (senderBalance < amount) {
      return { ok: false, value: this.ERR_INVALID_AMOUNT };
    }
    this.state.balances.set(caller, senderBalance - amount);
    const recipientBalance = this.state.balances.get(recipient) ?? 0;
    this.state.balances.set(recipient, recipientBalance + amount);
    return { ok: true, value: true };
  }

  burn(caller: string, amount: number): ClarityResponse<boolean> {
    if (this.state.paused) {
      return { ok: false, value: this.ERR_PAUSED };
    }
    if (amount <= 0) {
      return { ok: false, value: this.ERR_INVALID_AMOUNT };
    }
    const senderBalance = this.state.balances.get(caller) ?? 0;
    if (senderBalance < amount) {
      return { ok: false, value: this.ERR_INVALID_AMOUNT };
    }
    this.state.balances.set(caller, senderBalance - amount);
    this.state.totalSupply -= amount;
    return { ok: true, value: true };
  }

  blacklist(caller: string, account: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin && caller !== this.state.governance) {
      return { ok: false, value: this.ERR_OWNER_ONLY };
    }
    this.state.blacklisted.set(account, true);
    return { ok: true, value: true };
  }

  unblacklist(caller: string, account: string): ClarityResponse<boolean> {
    if (caller !== this.state.admin && caller !== this.state.governance) {
      return { ok: false, value: this.ERR_OWNER_ONLY };
    }
    this.state.blacklisted.set(account, false);
    return { ok: true, value: true };
  }

  setMaxMetadataLen(caller: string, newLen: number): ClarityResponse<boolean> {
    if (caller !== this.state.admin && caller !== this.state.governance) {
      return { ok: false, value: this.ERR_OWNER_ONLY };
    }
    this.state.maxMetadataLen = newLen;
    return { ok: true, value: true };
  }
}

// Test setup
const accounts = {
  deployer: "deployer",
  minter: "wallet_1",
  user1: "wallet_2",
  user2: "wallet_3",
};

describe("RewardToken Contract", () => {
  let contract: RewardTokenMock;

  beforeEach(() => {
    contract = new RewardTokenMock();
    vi.resetAllMocks();
  });

  it("should initialize with correct token metadata", () => {
    expect(contract.getName()).toEqual({ ok: true, value: "VOLToken" });
    expect(contract.getSymbol()).toEqual({ ok: true, value: "VOL" });
    expect(contract.getDecimals()).toEqual({ ok: true, value: 6 });
    expect(contract.getTotalSupply()).toEqual({ ok: true, value: 0 });
  });

  it("should allow admin to add minter", () => {
    const addMinter = contract.addMinter(accounts.deployer, accounts.minter);
    expect(addMinter).toEqual({ ok: true, value: true });

    const isMinter = contract.isMinter(accounts.minter);
    expect(isMinter).toEqual({ ok: true, value: true });
  });

  it("should prevent non-admin from adding minter", () => {
    const addMinter = contract.addMinter(accounts.user1, accounts.user2);
    expect(addMinter).toEqual({ ok: false, value: 100 });
  });

  it("should allow minter to mint tokens with metadata", () => {
    contract.addMinter(accounts.deployer, accounts.minter);

    const mintResult = contract.mint(
      accounts.minter,
      1000,
      accounts.user1,
      "Reward for task completion"
    );
    expect(mintResult).toEqual({ ok: true, value: 1 });
    expect(contract.getBalance(accounts.user1)).toEqual({ ok: true, value: 1000 });
    expect(contract.getTotalSupply()).toEqual({ ok: true, value: 1000 });

    const mintRecord = contract.getMintRecord(1);
    expect(mintRecord).toEqual({
      ok: true,
      value: expect.objectContaining({
        amount: 1000,
        recipient: accounts.user1,
        metadata: "Reward for task completion",
      }),
    });
  });

  it("should prevent non-minter from minting", () => {
    const mintResult = contract.mint(
      accounts.user1,
      1000,
      accounts.user1,
      "Unauthorized mint"
    );
    expect(mintResult).toEqual({ ok: false, value: 105 });
  });

  it("should allow token transfer between users", () => {
    contract.addMinter(accounts.deployer, accounts.minter);
    contract.mint(accounts.minter, 1000, accounts.user1, "Test mint");

    const transferResult = contract.transfer(
      accounts.user1,
      500,
      accounts.user2
    );
    expect(transferResult).toEqual({ ok: true, value: true });
    expect(contract.getBalance(accounts.user1)).toEqual({ ok: true, value: 500 });
    expect(contract.getBalance(accounts.user2)).toEqual({ ok: true, value: 500 });
  });

  it("should prevent transfer of insufficient balance", () => {
    contract.addMinter(accounts.deployer, accounts.minter);
    contract.mint(accounts.minter, 100, accounts.user1, "Test mint");

    const transferResult = contract.transfer(
      accounts.user1,
      200,
      accounts.user2
    );
    expect(transferResult).toEqual({ ok: false, value: 103 });
  });

  it("should allow burning tokens", () => {
    contract.addMinter(accounts.deployer, accounts.minter);
    contract.mint(accounts.minter, 1000, accounts.user1, "Test mint");

    const burnResult = contract.burn(accounts.user1, 300);
    expect(burnResult).toEqual({ ok: true, value: true });
    expect(contract.getBalance(accounts.user1)).toEqual({ ok: true, value: 700 });
    expect(contract.getTotalSupply()).toEqual({ ok: true, value: 700 });
  });

  it("should pause and unpause contract", () => {
    const pauseResult = contract.pause(accounts.deployer);
    expect(pauseResult).toEqual({ ok: true, value: true });
    expect(contract.isPaused()).toEqual({ ok: true, value: true });

    const mintDuringPause = contract.mint(
      accounts.deployer,
      1000,
      accounts.user1,
      "Paused mint"
    );
    expect(mintDuringPause).toEqual({ ok: false, value: 102 });

    const unpauseResult = contract.unpause(accounts.deployer);
    expect(unpauseResult).toEqual({ ok: true, value: true });
    expect(contract.isPaused()).toEqual({ ok: true, value: false });
  });

  it("should prevent metadata exceeding max length", () => {
    contract.addMinter(accounts.deployer, accounts.minter);

    const longMetadata = "a".repeat(501);
    const mintResult = contract.mint(
      accounts.minter,
      1000,
      accounts.user1,
      longMetadata
    );
    expect(mintResult).toEqual({ ok: false, value: 107 });
  });

  it("should allow admin to blacklist and prevent actions", () => {
    contract.addMinter(accounts.deployer, accounts.minter);
    contract.mint(accounts.minter, 1000, accounts.user1, "Test mint");

    const blacklistResult = contract.blacklist(accounts.deployer, accounts.user1);
    expect(blacklistResult).toEqual({ ok: true, value: true });
    expect(contract.isBlacklisted(accounts.user1)).toEqual({ ok: true, value: true });

    const transferResult = contract.transfer(accounts.user1, 500, accounts.user2);
    expect(transferResult).toEqual({ ok: false, value: 108 });
  });

  it("should allow setting max metadata length", () => {
    const setLenResult = contract.setMaxMetadataLen(accounts.deployer, 1000);
    expect(setLenResult).toEqual({ ok: true, value: true });
    expect(contract.getMaxMetadataLen()).toEqual({ ok: true, value: 1000 });
  });

  it("should prevent mint exceeding max supply", () => {
    contract.addMinter(accounts.deployer, accounts.minter);
    const largeAmount = 1000000001;
    const mintResult = contract.mint(
      accounts.minter,
      largeAmount,
      accounts.user1,
      "Large mint"
    );
    expect(mintResult).toEqual({ ok: false, value: 109 });
  });
});