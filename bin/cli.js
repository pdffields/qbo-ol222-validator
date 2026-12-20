#!/usr/bin/env node
import fs from 'node:fs';
import path from 'node:path';
import { US_BANK_INTU_BIDS, repairToQbo, validateQbo } from '../src/index.js';

const args = process.argv.slice(2);
if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
	console.log(`qbo-ol222-validator: Validate & repair QuickBooks .QBO / Quicken .QFX / Bank .OFX files locally.

Usage:
  qbo-ol222-validator <input.qbo|input.qfx|input.ofx> [options]

Options:
  --json             Output full diagnostic report as JSON
  --fix <out.qbo>    Write a repaired QuickBooks OFX 1.02 .QBO file
  --bid <number>     Set QuickBooks <INTU.BID> (default: 3000 universal; e.g. 10898 Chase, 5959 BofA)
  --credit-card      Emit <CREDITCARDMSGSRSV1> / <CCACCTFROM> envelope
  --invert-signs     Flip positive/negative amounts for US credit card statements
  --list-bids        List 12 verified US bank INTU.BID codes

Browser UI (no install, 0 bytes uploaded): https://www.pdffields.com/qbo-file-validator`);
	process.exit(0);
}

if (args.includes('--list-bids')) {
	for (const b of US_BANK_INTU_BIDS) {
		console.log(`${b.intuBid.padEnd(6)} | BANKID ${b.bankId} | ${b.label}`);
	}
	process.exit(0);
}

const filePath = args.find((a) => !a.startsWith('-'));
if (!filePath || !fs.existsSync(filePath)) {
	console.error(`Error: file not found: ${filePath || '(missing)'}`);
	process.exit(2);
}

const raw = fs.readFileSync(filePath, 'utf8');
const report = validateQbo(raw, path.basename(filePath));

const fixIdx = args.indexOf('--fix');
const bidIdx = args.indexOf('--bid');
const outPath = fixIdx >= 0 ? args[fixIdx + 1] : null;
const bid = bidIdx >= 0 ? args[bidIdx + 1] : undefined;

if (args.includes('--json')) {
	console.log(JSON.stringify(report, null, 2));
} else {
	console.log(`File: ${report.fileName} (${report.transactionCount} transactions)`);
	console.log(`Envelope: ${report.envelopeType} | INTU.BID: ${report.intuBid || 'MISSING'} | Format: ${report.isXmlOfx2 ? 'OFX 2.x XML' : 'OFX 1.02 SGML'}`);
	console.log(`Errors: ${report.errorCount} | Warnings: ${report.warningCount} | Valid: ${report.isValid ? 'YES' : 'NO'}`);
	for (const issue of report.issues) {
		console.log(`  [${issue.severity.toUpperCase()} ${issue.code}] ${issue.message}`);
	}
}

if (outPath) {
	const repaired = repairToQbo(report, {
		intuBid: bid,
		accountType: args.includes('--credit-card') ? 'CREDITCARD' : undefined,
		invertSigns: args.includes('--invert-signs')
	});
	fs.writeFileSync(outPath, repaired, 'utf8');
	const check = validateQbo(repaired, path.basename(outPath));
	console.log(`Wrote repaired QuickBooks .QBO to ${outPath} (errors=${check.errorCount}, valid=${check.isValid})`);
}

process.exit(report.errorCount > 0 && !outPath ? 1 : 0);
