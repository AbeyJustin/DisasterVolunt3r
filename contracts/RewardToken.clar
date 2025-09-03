;; RewardToken.clar
;; Enhanced SIP-10 compliant fungible token for volunteer rewards in DisasterVolunt3r.
;; Features: Minting with metadata, multiple minters, pausing, admin controls, burning, transfer with memo,
;; mint records, blacklisting, and governance hooks for future DAO integration.

(define-fungible-token vol-token u1000000000) ;; Max supply: 1 billion

(define-constant contract-owner tx-sender)
(define-constant err-owner-only (err u100))
(define-constant err-unauthorized (err u101))
(define-constant err-paused (err u102))
(define-constant err-invalid-amount (err u103))
(define-constant err-invalid-recipient (err u104))
(define-constant err-invalid-minter (err u105))
(define-constant err-already-registered (err u106))
(define-constant err-metadata-too-long (err u107))
(define-constant err-blacklisted (err u108))
(define-constant err-max-supply-exceeded (err u109))
(define-constant err-transfer-failed (err u110))

(define-data-var paused bool false)
(define-data-var admin principal contract-owner)
(define-data-var total-supply uint u0)
(define-data-var max-metadata-len uint u500)

(define-map minters principal bool)
(define-map blacklisted principal bool)
(define-map mint-records uint {minter: principal, amount: uint, recipient: principal, metadata: (string-utf8 500), timestamp: uint})
(define-data-var mint-counter uint u0)

;; Governance placeholder (for future DAO)
(define-data-var governance principal contract-owner)

;; Public Functions

(define-public (transfer (amount uint) (recipient principal) (memo (optional (buff 34))))
  (let ((sender tx-sender))
    (asserts! (not (var-get paused)) err-paused)
    (asserts! (not (default-to false (map-get? blacklisted sender))) err-blacklisted)
    (asserts! (not (default-to false (map-get? blacklisted recipient))) err-blacklisted)
    (asserts! (> amount u0) err-invalid-amount)
    (match (ft-transfer? vol-token amount sender recipient)
      success (ok true)
      error (err err-transfer-failed))
  )
)

(define-public (mint (amount uint) (recipient principal) (metadata (string-utf8 500)))
  (let ((minter tx-sender) (new-total (+ (var-get total-supply) amount)) (record-id (+ (var-get mint-counter) u1)))
    (asserts! (not (var-get paused)) err-paused)
    (asserts! (default-to false (map-get? minters minter)) err-invalid-minter)
    (asserts! (> amount u0) err-invalid-amount)
    (asserts! (not (is-eq recipient contract-owner)) err-invalid-recipient) ;; Prevent mint to owner as example
    (asserts! (<= (len metadata) (var-get max-metadata-len)) err-metadata-too-long)
    (asserts! (<= new-total (ft-get-supply vol-token)) err-max-supply-exceeded) ;; Note: ft-get-supply is max, but we track total
    (asserts! (not (default-to false (map-get? blacklisted recipient))) err-blacklisted)
    (try! (ft-mint? vol-token amount recipient))
    (map-set mint-records record-id {minter: minter, amount: amount, recipient: recipient, metadata: metadata, timestamp: block-height})
    (var-set mint-counter record-id)
    (var-set total-supply new-total)
    (ok record-id)
  )
)

(define-public (burn (amount uint))
  (let ((sender tx-sender))
    (asserts! (not (var-get paused)) err-paused)
    (asserts! (> amount u0) err-invalid-amount)
    (try! (ft-burn? vol-token amount sender))
    (var-set total-supply (- (var-get total-supply) amount))
    (ok true)
  )
)

(define-public (add-minter (new-minter principal))
  (begin
    (asserts! (or (is-eq tx-sender (var-get admin)) (is-eq tx-sender (var-get governance))) err-owner-only)
    (asserts! (not (default-to false (map-get? minters new-minter))) err-already-registered)
    (map-set minters new-minter true)
    (ok true)
  )
)

(define-public (remove-minter (minter principal))
  (begin
    (asserts! (or (is-eq tx-sender (var-get admin)) (is-eq tx-sender (var-get governance))) err-owner-only)
    (map-set minters minter false)
    (ok true)
  )
)

(define-public (pause)
  (begin
    (asserts! (or (is-eq tx-sender (var-get admin)) (is-eq tx-sender (var-get governance))) err-owner-only)
    (var-set paused true)
    (ok true)
  )
)

(define-public (unpause)
  (begin
    (asserts! (or (is-eq tx-sender (var-get admin)) (is-eq tx-sender (var-get governance))) err-owner-only)
    (var-set paused false)
    (ok true)
  )
)

(define-public (set-admin (new-admin principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) err-owner-only)
    (var-set admin new-admin)
    (ok true)
  )
)

(define-public (set-governance (new-governance principal))
  (begin
    (asserts! (is-eq tx-sender (var-get admin)) err-owner-only)
    (var-set governance new-governance)
    (ok true)
  )
)

(define-public (blacklist (account principal))
  (begin
    (asserts! (or (is-eq tx-sender (var-get admin)) (is-eq tx-sender (var-get governance))) err-owner-only)
    (map-set blacklisted account true)
    (ok true)
  )
)

(define-public (unblacklist (account principal))
  (begin
    (asserts! (or (is-eq tx-sender (var-get admin)) (is-eq tx-sender (var-get governance))) err-owner-only)
    (map-set blacklisted account false)
    (ok true)
  )
)

(define-public (set-max-metadata-len (new-len uint))
  (begin
    (asserts! (or (is-eq tx-sender (var-get admin)) (is-eq tx-sender (var-get governance))) err-owner-only)
    (var-set max-metadata-len new-len)
    (ok true)
  )
)

;; Read-Only Functions

(define-read-only (get-balance (account principal))
  (ft-get-balance vol-token account)
)

(define-read-only (get-total-supply)
  (var-get total-supply)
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

(define-read-only (is-minter (account principal))
  (default-to false (map-get? minters account))
)

(define-read-only (is-paused)
  (var-get paused)
)

(define-read-only (get-admin)
  (var-get admin)
)

(define-read-only (get-governance)
  (var-get governance)
)

(define-read-only (get-mint-record (record-id uint))
  (map-get? mint-records record-id)
)

(define-read-only (get-mint-counter)
  (var-get mint-counter)
)

(define-read-only (is-blacklisted (account principal))
  (default-to false (map-get? blacklisted account))
)

(define-read-only (get-max-metadata-len)
  (var-get max-metadata-len)
)

;; Initialize minters (post-deploy call if needed)
(map-set minters contract-owner true)