# DisasterVolunt3r

## Overview

DisasterVolunt3r is a Web3 project built on the Stacks blockchain using Clarity smart contracts. It addresses real-world challenges in disaster response by creating a decentralized platform that matches volunteers with urgent tasks (e.g., supply distribution, medical aid, or cleanup in areas affected by floods, earthquakes, or wildfires). The blockchain ensures transparent tracking of volunteer work, preventing fraud and enabling fair rewards. Rewards are distributed in a custom fungible token (VOLToken), funded by donations, incentivizing participation and solving issues like volunteer burnout and coordination inefficiencies seen in events like Hurricane Katrina or the 2023 Turkey earthquakes.

Key features:
- **Volunteer Matching**: Volunteers register skills and availability; tasks are posted by verified organizations and matched algorithmically (off-chain for efficiency, on-chain for assignment).
- **Work Tracking**: All actions (task creation, assignment, completion) are logged immutably on the blockchain.
- **Rewards System**: Volunteers earn tokens upon verified completion, redeemable for goods, services, or fiat via partners.
- **Donation Funding**: Donors contribute STX or other assets, which fund the reward pool.
- **Governance**: A DAO allows community decisions on platform rules.

This project solves real-world problems by:
- Reducing centralized bottlenecks in organizations like Red Cross, where volunteer data is siloed.
- Ensuring accountability in aid distribution to prevent mismanagement.
- Encouraging global participation through tokenized incentives, especially in under-resourced areas.
- Providing verifiable records for donors and governments to track impact.

The project consists of 6 solid smart contracts written in Clarity, deployed on Stacks (Bitcoin-secured for security). It assumes integration with an off-chain frontend (e.g., React app) for user interfaces and matching logic, with on-chain calls for critical operations.

## Architecture

- **Frontend**: Web app for volunteer registration, task browsing, submission of proofs (e.g., photos via IPFS).
- **Off-chain Components**: Matching engine (e.g., using Node.js with algorithms for skill-location matching), oracle for disaster data (e.g., from APIs like USGS earthquakes).
- **On-chain Components**: 6 Clarity contracts handling registry, tasks, assignments, verifications, rewards, and donations.
- **Token Standard**: Uses SIP-10 for VOLToken (fungible token).
- **Security**: Contracts use principals for access control, post-conditions for invariants, and read-only functions for queries.
- **Flow**:
  1. Organizations post tasks.
  2. Volunteers register and get matched/assigned.
  3. Volunteers complete tasks and submit proofs.
  4. Verifiers (e.g., community or AI) approve.
  5. Rewards are minted and transferred.
  6. Donors fund the pool.

## Smart Contracts

Below are the 6 Clarity smart contracts. Each is designed to be modular, secure, and composable. Code is provided in full for clarity (pun intended). Deploy them in order: RewardToken, VolunteerRegistry, TaskManager, TaskAssignment, Verification, DonationHandler.

### 1. RewardToken.clar (SIP-10 Fungible Token for Rewards)

This contract defines the VOLToken, used to reward volunteers. It includes minting logic restricted to the reward pool.

```clarity
;; RewardToken.clar
;; SIP-10 compliant fungible token for volunteer rewards.

(define-fungible-token vol-token u1000000000) ;; Max supply: 1 billion

(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-not-enough-balance (err u101))
(define-constant err-invalid-amount (err u102))

(define-public (transfer (amount uint) (sender principal) (recipient principal) (memo (optional (buff 34))))
  (begin
    (asserts! (is-eq tx-sender sender) (err u103)) ;; Only sender can transfer
    (try! (ft-transfer? vol-token amount sender recipient))
    (ok true)
  )
)

(define-public (mint (amount uint) (recipient principal))
  (begin
    (asserts! (is-eq tx-sender contract-owner) err-owner-only) ;; Later, owner will be DonationHandler or Governance
    (asserts! (> amount u0) err-invalid-amount)
    (ft-mint? vol-token amount recipient)
  )
)

(define-public (burn (amount uint) (owner principal))
  (begin
    (asserts! (is-eq tx-sender owner) err-owner-only)
    (ft-burn? vol-token amount owner)
  )
)

(define-read-only (get-balance (account principal))
  (ft-get-balance vol-token account)
)

(define-read-only (get-total-supply)
  (ft-get-supply vol-token)
)

(define-read-only (get-name)
  (ok "VOLToken")
)

(define-read-only (get-symbol)
  (ok "VOL")
)

(define-read-only (get-decimals)
  (ok u6)
)

(define-read-only (get-token-uri)
  (ok (some "https://disastervolunt3r.com/token-metadata.json"))
)
```

### 2. VolunteerRegistry.clar (Registers Volunteers)

Handles volunteer profiles, including skills and status.

```clarity
;; VolunteerRegistry.clar
;; Registers volunteers with profiles.

(define-map volunteers principal {skills: (list 10 (string-ascii 32)), location: (string-ascii 64), active: bool})
(define-map volunteer-count uint principal)

(define-constant err-already-registered (err u200))
(define-constant err-not-registered (err u201))
(define-constant err-invalid-data (err u202))

(define-public (register (skills (list 10 (string-ascii 32))) (location (string-ascii 64)))
  (begin
    (asserts! (is-none (map-get? volunteers tx-sender)) err-already-registered)
    (asserts! (> (len skills) u0) err-invalid-data)
    (map-set volunteers tx-sender {skills: skills, location: location, active: true})
    (ok true)
  )
)

(define-public (update-profile (skills (list 10 (string-ascii 32))) (location (string-ascii 64)))
  (begin
    (asserts! (is-some (map-get? volunteers tx-sender)) err-not-registered)
    (map-set volunteers tx-sender {skills: skills, location: location, active: true})
    (ok true)
  )
)

(define-public (deactivate)
  (begin
    (asserts! (is-some (map-get? volunteers tx-sender)) err-not-registered)
    (map-set volunteers tx-sender (merge (unwrap! (map-get? volunteers tx-sender) err-not-registered) {active: false}))
    (ok true)
  )
)

(define-read-only (get-profile (volunteer principal))
  (map-get? volunteers volunteer)
)

(define-read-only (is-registered (volunteer principal))
  (is-some (map-get? volunteers volunteer))
)
```

### 3. TaskManager.clar (Creates and Manages Tasks)

Allows authorized principals (e.g., disaster orgs) to post tasks.

```clarity
;; TaskManager.clar
;; Manages disaster tasks.

(define-map tasks uint {creator: principal, description: (string-ascii 256), skills-required: (list 5 (string-ascii 32)), location: (string-ascii 64), status: (string-ascii 32), reward-amount: uint})
(define-data-var task-counter uint u0)
(define-map authorized-creators principal bool)

(define-constant err-not-authorized (err u300))
(define-constant err-invalid-task (err u301))
(define-constant status-open "open")
(define-constant status-assigned "assigned")
(define-constant status-completed "completed")

(define-public (add-authorized-creator (creator principal))
  (begin
    (asserts! (is-eq tx-sender contract-caller) err-not-authorized) ;; Assume caller is governance
    (map-set authorized-creators creator true)
    (ok true)
  )
)

(define-public (create-task (description (string-ascii 256)) (skills-required (list 5 (string-ascii 32))) (location (string-ascii 64)) (reward-amount uint))
  (let ((task-id (var-get task-counter)))
    (asserts! (default-to false (map-get? authorized-creators tx-sender)) err-not-authorized)
    (asserts! (> (len description) u0) err-invalid-task)
    (map-set tasks task-id {creator: tx-sender, description: description, skills-required: skills-required, location: location, status: status-open, reward-amount: reward-amount})
    (var-set task-counter (+ task-id u1))
    (ok task-id)
  )
)

(define-public (update-task-status (task-id uint) (new-status (string-ascii 32)))
  (let ((task (unwrap! (map-get? tasks task-id) err-invalid-task)))
    (asserts! (is-eq (get creator task) tx-sender) err-not-authorized)
    (map-set tasks task-id (merge task {status: new-status}))
    (ok true)
  )
)

(define-read-only (get-task (task-id uint))
  (map-get? tasks task-id)
)
```

### 4. TaskAssignment.clar (Assigns Tasks to Volunteers)

Handles matching and assignment (off-chain matching calls this on-chain).

```clarity
;; TaskAssignment.clar
;; Assigns tasks to volunteers.

(define-map assignments uint {task-id: uint, volunteer: principal, assigned-at: uint})
(define-data-var assignment-counter uint u0)

(define-constant err-task-not-open (err u400))
(define-constant err-not-volunteer (err u401))

(define-public (assign-task (task-id uint) (volunteer principal))
  (let ((task (unwrap! (get-task task-id) err-task-not-open)) (assignment-id (var-get assignment-counter)))
    (asserts! (is-eq (get status task) status-open) err-task-not-open)
    (asserts! (is-registered volunteer) err-not-volunteer)
    (try! (update-task-status task-id status-assigned))
    (map-set assignments assignment-id {task-id: task-id, volunteer: volunteer, assigned-at: block-height})
    (var-set assignment-counter (+ assignment-id u1))
    (ok assignment-id)
  )
)

(define-read-only (get-assignment (assignment-id uint))
  (map-get? assignments assignment-id)
)

(define-read-only (get-assignments-for-volunteer (volunteer principal))
  (filter (lambda (assign) (is-eq (get volunteer assign) volunteer)) (map-get? assignments)) ;; Simplified; use fold in prod
)
```

### 5. Verification.clar (Verifies Task Completion)

Verifiers (authorized) approve completions, triggering rewards.

```clarity
;; Verification.clar
;; Verifies task completions.

(define-map completions uint {assignment-id: uint, proof: (string-ascii 256), verified: bool, verifier: (optional principal)})
(define-data-var completion-counter uint u0)

(define-constant err-not-assigned (err u500))
(define-constant err-already-verified (err u501))

(define-public (submit-completion (assignment-id uint) (proof (string-ascii 256))) ;; Proof e.g., IPFS hash
  (let ((completion-id (var-get completion-counter)))
    (asserts! (is-some (get-assignment assignment-id)) err-not-assigned)
    (map-set completions completion-id {assignment-id: assignment-id, proof: proof, verified: false, verifier: none})
    (var-set completion-counter (+ completion-id u1))
    (ok completion-id)
  )
)

(define-public (verify-completion (completion-id uint))
  (let ((completion (unwrap! (map-get? completions completion-id) err-not-assigned)))
    (asserts! (not (get verified completion)) err-already-verified)
    (asserts! (default-to false (map-get? authorized-creators tx-sender)) err-not-authorized) ;; Verifiers are authorized creators
    (map-set completions completion-id (merge completion {verified: true, verifier: (some tx-sender)}))
    (let ((assignment (unwrap! (get-assignment (get assignment-id completion)) err-not-assigned))
          (task (unwrap! (get-task (get task-id assignment)) err-not-assigned)))
      (try! (update-task-status (get task-id assignment) status-completed))
      (try! (mint (get reward-amount task) (get volunteer assignment))) ;; Call RewardToken mint
    )
    (ok true)
  )
)

(define-read-only (get-completion (completion-id uint))
  (map-get? completions completion-id)
)
```

### 6. DonationHandler.clar (Handles Donations for Reward Pool)

Receives STX donations and mints VOLTokens accordingly.

```clarity
;; DonationHandler.clar
;; Handles donations to fund rewards.

(define-data-var reward-pool uint u0)
(define-map donations principal uint)

(define-constant err-invalid-donation (err u600))
(define-constant conversion-rate u100) ;; 1 STX = 100 VOL (example)

(define-public (donate)
  (let ((amount (stx-get-balance tx-sender)))
    (asserts! (> amount u0) err-invalid-donation)
    (try! (stx-transfer? amount tx-sender (as-contract tx-sender)))
    (map-set donations tx-sender (+ (default-to u0 (map-get? donations tx-sender)) amount))
    (let ((tokens-to-mint (* amount conversion-rate)))
      (try! (as-contract (mint tokens-to-mint (as-contract tx-sender)))) ;; Mint to contract for pool
    )
    (var-set reward-pool (+ (var-get reward-pool) amount))
    (ok amount)
  )
)

(define-read-only (get-donation (donor principal))
  (default-to u0 (map-get? donations donor))
)

(define-read-only (get-reward-pool)
  (var-get reward-pool)
)
```

## Deployment

1. Install Clarinet (Stacks dev tool).
2. Create a new project: `clarinet new disastervolunt3r`.
3. Add the above .clar files to `contracts/`.
4. Write tests in `tests/`.
5. Deploy to Stacks testnet/mainnet via Clarinet or Hiro tools.
6. Set contract-owner in RewardToken to DonationHandler post-deployment.

## Usage

- Integrate with a dApp: Use @stacks/transactions for calls.
- Example: Register volunteer -> Create task -> Assign -> Submit proof -> Verify -> Reward.

## Future Improvements

- Integrate oracles for real-time disaster data.
- Add DAO governance contract (7th if needed).
- NFT badges for top volunteers.

## License

MIT License.