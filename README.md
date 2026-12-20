# qbo-ol222-validator

Zero-dependency CLI and Node.js ESM library to validate and auto-repair QuickBooks Web Connect (`.QBO`), Quicken (`.QFX`), and bank `.OFX` files locally.

Catches and fixes the exact parser issues that trigger **QuickBooks Error OL-222** and **QuickBooks Error OL-332** before import:

- **OFX 2.x XML declarations** (`<?xml ...?>`, `<?OFX ...?>`) rewritten to classic QuickBooks OFX 1.02 SGML (`OFXHEADER:100`)
- **Unescaped SGML characters** (`&`, `<`, `>`) and non-ASCII/UTF-8 BOM bytes inside `<NAME>` and `<MEMO>` tags
- **Missing or expired `<INTU.BID>`** codes (ships with 12 verified US bank `INTU.BID` presets plus the `3000` universal fallback)
- **Quicken `<INTU.USERID>`** tags stripped cleanly for QuickBooks Desktop & Online
- **Duplicate `<FITID>`** values replaced with deterministic FNV-1a hashes so QuickBooks does not silently drop rows
- **Wrong account envelope** (`<BANKMSGSRSV1>` vs `<CREDITCARDMSGSRSV1>`) and **reversed credit card signs** (`--credit-card --invert-signs`)

## Quick Start

Zero dependencies, requires Node.js 18+:

```bash
git clone https://github.com/pdffields/qbo-ol222-validator.git
cd qbo-ol222-validator

# Audit a .QBO, .QFX, or .OFX file locally
node bin/cli.js statement.qbo

# Convert a Quicken .QFX or broken .QBO to a clean QuickBooks credit card .QBO
node bin/cli.js amex.qfx --bid 3101 --credit-card --invert-signs --fix amex-clean.qbo

# List verified US bank INTU.BID codes
node bin/cli.js --list-bids

# Run unit tests
npm test
```

## Programmatic Usage

```js
import { validateQbo, repairToQbo } from 'qbo-ol222-validator';

const report = validateQbo(rawText, 'chase-nov2026.qfx');
if (!report.isValid) {
  const cleanQbo = repairToQbo(report, { intuBid: '10898', accountType: 'CHECKING' });
}
```

## Browser-Local GUI & Extensions (Zero Uploads)

Prefer a visual workbench without the command line?

- **Online .QBO Validator & Error OL-222 Repair**: https://www.pdffields.com/qbo-file-validator
- **Quicken .QFX / Bank .OFX to .QBO & Excel Converter**: https://www.pdffields.com/qfx-to-qbo
- **Convert Archived PDF Bank Statements to .QBO**: https://www.pdffields.com/pdf-to-qbo
- **Free Zero-Permission Chrome Extension**: https://chromewebstore.google.com/detail/pdffields-quickbooks-qbo/pmdgefhnndmijdaliieeadlcbckflfnp
- **Free Zero-Permission Firefox Add-on**: https://addons.mozilla.org/en-US/firefox/addon/pdffields-qbo-validator/

## License

MIT. Maintained by [PDFFields](https://www.pdffields.com).
