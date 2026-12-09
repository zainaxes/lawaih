# Inventory comparison · Python 3.9 or newer

## What the supplied program proves

check_coverage.py compares one release snapshot to an independently approved reference and a separate six-book inventory. It checks identities, expected hashes, revision bindings, rights and approval IDs, ordering, duplicate entries and deficits. It does not verify signatures, inspect a real database, read the original religious texts, determine permissions or judge meaning. It always emits approval_assessed as false. Never use it as a release authorizer.

## Inputs the implementation agent must produce

1. Validate two separate signed review artifacts using the authorized local trust store. Check signer scope, trust chain, expiry, withdrawal and intended environment. Obtain the two SHA-256 pins through protected review records independently of the tested export. Never generate both expected files from the same import, or accept values supplied by the application under test as trust roots. No authentic review records are bundled in this packet.
2. Build reference.json from the approved content register. Use exactly eight object keys named quran, bukhari, muslim, abudawud, tirmidhi, nasai, ibnmajah and masail. Each maps stable ID strings to an object containing exactly sha256, revision, locator, rights and approval. All values are nonempty printable strings up to 512 characters. The digest is lowercase hexadecimal SHA-256. Evidence IDs resolve to external records. Do not include names of private users.
3. Build inventory.json independently from reviewed edition tables of contents and ordered report locators. Include only the six book keys. Each maps to edition (string), total (integer) and chapters (array). A chapter has key (unique string within edition) and ids (ordered array of unique strings). Use book/edition/chapter/locator as the ID. Escape any embedded slash in a component before constructing the key. Preserve deliberately empty headings only if approved as such. Verify the number and names of chapters independently, including empty headings. At least two chapters and 1,000 reports per book are sanity checks against tiny demos, never official collection sizes. Only the complete reviewed edition defines the real denominator.
4. Export export.json from the application using a consistent local release snapshot. Use the same eight group names, each containing an array of records with the five reference fields plus id and state. Set state to verified only for an independently verified, currently eligible member of this snapshot. This is the comparison projection, not a change to the database publication state. Include duplicate and broken records. Do not filter them away. Run a separate pass against each offline export. For a pilot or partial download, use a scoped comparison in the application and keep the full release check outstanding.

## Ordering and digest profile

- Quran keys use ASCII surah:ayah in numeric order from 1:1 through 114:6. Compare the untouched approved Uthmani verse encoded as UTF-8, without the source file delimiter. Document removal of delimiters in a reviewed extraction profile. Hash the original file separately. Apply separate layer checks to IndoPak and the rest of the reader.
- Hadith IDs follow the signed inventory in chapter and report order. Use a reviewed versioned canonical JSON profile for source content, chain, text, grade evidence, variants and any material qualifications.
- Masail use stable ASCII issue IDs sorted lexically. Use a versioned canonical digest over the substantive issue, conditions, exceptions and approved conclusion. Exclude generated IDs, order, presentation labels and ingestion timestamps from issue identity. Preserve exact citations separately. Check semantic duplicates independently with qualified review.
- Recompute digests from served and installed payloads independently of stored database hashes. Use the same documented canonicalization for reference and export. Do not normalize quoted religious text. Bind layer-specific rights and approvals independently.

## Run locally

From this folder, with reference.json, inventory.json and export.json replaced by the actual private paths outside the packet, run the following commands. The two environment values come from the trusted process above.

```sh
python3 -B test_coverage.py
python3 -B check_coverage.py reference.json inventory.json export.json \
  --reference-sha256 "$LAWAIH_REFERENCE_SHA256" \
  --inventory-sha256 "$LAWAIH_INVENTORY_SHA256" > ../coverage.json
```

Exit 0 is a structural match. Exit 1 identifies discrepancies including wrong order. Exit 2 indicates invalid input, untrusted digest or an inconsistent denominator. Missing inputs are a blocker. Preserve the report even on failure. The synthetic demonstration in test_coverage.py is deliberately artificial and tests program behavior only. Never use it as a source, expected production inventory or reviewer identity.
