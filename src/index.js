/**
 * qbo-ol222-validator
 * Zero-dependency QuickBooks .QBO / Quicken .QFX / Bank .OFX validator & OL-222 / OL-332 repair library.
 * Maintained by PDFFields (https://www.pdffields.com/qbo-file-validator).
 */

export const US_BANK_INTU_BIDS = Object.freeze([
	{ label: 'Wells Fargo (Universal QuickBooks default)', intuBid: '3000', bankId: '121000248' },
	{ label: 'Chase', intuBid: '10898', bankId: '021000021' },
	{ label: 'Bank of America', intuBid: '5959', bankId: '026009593' },
	{ label: 'Capital One', intuBid: '1009', bankId: '051405515' },
	{ label: 'Citibank', intuBid: '24909', bankId: '021000089' },
	{ label: 'U.S. Bank', intuBid: '6812', bankId: '091000022' },
	{ label: 'PNC Bank', intuBid: '6209', bankId: '043000096' },
	{ label: 'American Express', intuBid: '3101', bankId: '000000000' },
	{ label: 'Discover Bank & Card', intuBid: '7101', bankId: '031100649' },
	{ label: 'Truist Bank', intuBid: '147', bankId: '061000104' },
	{ label: 'TD Bank', intuBid: '12103', bankId: '031101266' },
	{ label: 'Navy Federal Credit Union', intuBid: '70860', bankId: '256074974' }
]);

const KNOWN_BID_MAP = new Map(US_BANK_INTU_BIDS.map((b) => [b.intuBid, b]));
const CREDIT_CARD_BIDS = new Set(['3101', '1009', '7101']);
const UNESCAPED_AMP_RE = /&(?!(?:amp|lt|gt|quot|apos|#\d+|#x[0-9a-fA-F]+);)/;
const NON_ASCII_OR_CTRL_RE = /[^\x20-\x7E]/;

function round2(n) {
	const r = Math.round(n * 100) / 100;
	return Object.is(r, -0) ? 0 : r;
}

function escapeRegExp(s) {
	return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function extractTag(block, tag) {
	const esc = escapeRegExp(tag);
	const xml = new RegExp(`<${esc}>([\\s\\S]*?)<\\/${esc}>`, 'i').exec(block);
	if (xml) return xml[1].trim();
	const sgml = new RegExp(`<${esc}>([^<\\r\\n]+)`, 'i').exec(block);
	return sgml ? sgml[1].trim() : null;
}

function sanitizeOfx(val, maxLen) {
	return String(val ?? '')
		.replace(/[^\x20-\x7E]+/g, ' ')
		.replace(/[<>]/g, '')
		.replace(/&(?!amp;)/g, '&amp;')
		.replace(/\s+/g, ' ')
		.trim()
		.slice(0, maxLen);
}

function stableFitId(dtPosted, amount, name, index) {
	const input = `${dtPosted}|${amount.toFixed(2)}|${name}|${index}`;
	let h = 2166136261;
	for (let i = 0; i < input.length; i++) {
		h ^= input.charCodeAt(i);
		h = Math.imul(h, 16777619);
	}
	return `${dtPosted.slice(0, 8)}${(h >>> 0).toString(16).padStart(8, '0')}`;
}

/**
 * Validate a QuickBooks .QBO, Quicken .QFX, or bank .OFX file string.
 */
export function validateQbo(rawText, fileName = 'statement.qbo') {
	const issues = [];
	const text = String(rawText ?? '');
	const hasBom = text.charCodeAt(0) === 0xfeff;
	const clean = hasBom ? text.slice(1) : text;

	const ofxIdx = clean.search(/<OFX>/i);
	const headerPart = ofxIdx >= 0 ? clean.slice(0, ofxIdx) : clean.slice(0, 500);
	const bodyPart = ofxIdx >= 0 ? clean.slice(ofxIdx) : clean;

	const isXmlOfx2 = /<\?xml/i.test(headerPart) || /<\?OFX/i.test(headerPart);
	const hasQuickenUserId = /<INTU\.USERID>/i.test(bodyPart);

	if (hasBom) {
		issues.push({
			severity: 'error',
			code: 'OL-222',
			message: 'UTF-8 Byte Order Mark (BOM) detected at start of file; QuickBooks Desktop requires plain USASCII.'
		});
	}

	if (isXmlOfx2) {
		issues.push({
			severity: 'error',
			code: 'OL-222',
			message: 'OFX 2.x XML declaration detected (<?xml / <?OFX). QuickBooks Desktop Web Connect requires OFX 1.02 SGML headers (OFXHEADER:100).'
		});
	} else {
		for (const req of ['OFXHEADER:100', 'DATA:OFXSGML', 'VERSION:102']) {
			if (!headerPart.toUpperCase().includes(req)) {
				issues.push({
					severity: 'warning',
					code: 'HEADER',
					message: `Missing classic OFX 1.02 header line "${req}".`
				});
			}
		}
	}

	if (hasQuickenUserId) {
		issues.push({
			severity: 'warning',
			code: 'QFX-SOURCE',
			message: 'Quicken-specific <INTU.USERID> tag detected; strip before QuickBooks Web Connect import.'
		});
	}

	const intuBid = extractTag(bodyPart, 'INTU.BID');
	const bankId = extractTag(bodyPart, 'BANKID');
	const acctId = extractTag(bodyPart, 'ACCTID') || '0001';
	const acctTypeRaw = (extractTag(bodyPart, 'ACCTTYPE') || '').toUpperCase();
	const currency = (extractTag(bodyPart, 'CURDEF') || 'USD').toUpperCase();
	const hasCcEnvelope = /<CREDITCARDMSGSRSV1>/i.test(bodyPart);
	const hasBankEnvelope = /<BANKMSGSRSV1>/i.test(bodyPart);
	const envelopeType = hasCcEnvelope
		? 'CREDITCARD'
		: hasBankEnvelope
			? acctTypeRaw === 'SAVINGS'
				? 'SAVINGS'
				: 'CHECKING'
			: 'UNKNOWN';

	if (!intuBid) {
		issues.push({
			severity: 'error',
			code: 'OL-332',
			message: 'Missing <INTU.BID> financial institution code. QuickBooks requires an active Intuit BID (e.g. 3000 universal, 10898 Chase, 5959 BofA).'
		});
	} else if (!/^\d+$/.test(intuBid) || !KNOWN_BID_MAP.has(intuBid)) {
		issues.push({
			severity: 'warning',
			code: 'OL-332',
			message: `<INTU.BID>${intuBid} is not in the verified 12-bank US Intuit BID table; verify or remap to 3000 if QuickBooks raises OL-332.`
		});
	}

	if (!/<\/OFX>/i.test(bodyPart)) {
		issues.push({
			severity: 'error',
			code: 'OL-222',
			message: 'Missing closing </OFX> root tag.'
		});
	}

	const blocks = [];
	const trnRe = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
	let match;
	while ((match = trnRe.exec(bodyPart)) !== null) {
		blocks.push(match[1]);
	}

	const seenFitIds = new Set();
	const transactions = [];
	let totalDeposits = 0;
	let totalWithdrawals = 0;
	let positiveCount = 0;
	let negativeCount = 0;

	for (let i = 0; i < blocks.length; i++) {
		const b = blocks[i];
		const dtPosted = (extractTag(b, 'DTPOSTED') || '').replace(/\D/g, '').slice(0, 14);
		const rawAmt = extractTag(b, 'TRNAMT') || '0';
		const amount = round2(Number(rawAmt));
		const fitId = extractTag(b, 'FITID') || '';
		const name = extractTag(b, 'NAME') || '';
		const memo = extractTag(b, 'MEMO') || '';
		const trnType = (extractTag(b, 'TRNTYPE') || (amount >= 0 ? 'CREDIT' : 'DEBIT')).toUpperCase();

		if (amount > 0) {
			totalDeposits += amount;
			positiveCount++;
		} else if (amount < 0) {
			totalWithdrawals += Math.abs(amount);
			negativeCount++;
		}

		for (const [label, val] of [
			['NAME', name],
			['MEMO', memo]
		]) {
			if (!val) continue;
			if (UNESCAPED_AMP_RE.test(val) || /[<>]/.test(val)) {
				issues.push({
					severity: 'error',
					code: 'OL-222',
					line: i + 1,
					message: `Tx #${i + 1} <${label}> contains unescaped SGML characters (&, <, or >): "${val}".`
				});
			}
			if (NON_ASCII_OR_CTRL_RE.test(val)) {
				issues.push({
					severity: 'error',
					code: 'OL-222',
					line: i + 1,
					message: `Tx #${i + 1} <${label}> contains non-ASCII or control characters.`
				});
			}
		}

		if (name.length > 32) {
			issues.push({
				severity: 'warning',
				code: 'LENGTH',
				line: i + 1,
				message: `Tx #${i + 1} <NAME> exceeds QuickBooks 32-character limit (${name.length} chars).`
			});
		}

		if (!fitId) {
			issues.push({
				severity: 'error',
				code: 'FITID-DUP',
				line: i + 1,
				message: `Tx #${i + 1} is missing a unique <FITID>.`
			});
		} else if (seenFitIds.has(fitId)) {
			issues.push({
				severity: 'error',
				code: 'FITID-DUP',
				line: i + 1,
				message: `Tx #${i + 1} reuses duplicate <FITID>${fitId}; QuickBooks will silently skip this row.`
			});
		} else {
			seenFitIds.add(fitId);
		}

		transactions.push({ index: i + 1, dtPosted, amount, fitId, name, memo, trnType });
	}

	const looksCreditCard =
		envelopeType === 'CREDITCARD' ||
		(intuBid && CREDIT_CARD_BIDS.has(intuBid)) ||
		/(credit|card|amex|capital[\s_-]*one|discover)/i.test(fileName);

	if (looksCreditCard && envelopeType !== 'CREDITCARD' && transactions.length > 0) {
		issues.push({
			severity: 'warning',
			code: 'ENVELOPE',
			message: 'Credit card file uses <BANKMSGSRSV1> instead of <CREDITCARDMSGSRSV1>; QuickBooks will try to map it to a Checking register.'
		});
	}

	const reversedCreditCardSigns =
		looksCreditCard && transactions.length >= 3 && positiveCount > negativeCount * 2;

	if (reversedCreditCardSigns) {
		issues.push({
			severity: 'warning',
			code: 'SIGNS',
			message: `Credit card statement has ${positiveCount} positive vs ${negativeCount} negative rows; QuickBooks expects credit card charges to be negative (DEBIT).`
		});
	}

	const errorCount = issues.filter((i) => i.severity === 'error').length;
	const warningCount = issues.filter((i) => i.severity === 'warning').length;

	return {
		fileName,
		isXmlOfx2,
		hasBom,
		hasQuickenUserId,
		intuBid,
		bankId,
		acctId,
		envelopeType,
		currency,
		transactionCount: transactions.length,
		totalDeposits: round2(totalDeposits),
		totalWithdrawals: round2(totalWithdrawals),
		netChange: round2(totalDeposits - totalWithdrawals),
		transactions,
		issues,
		errorCount,
		warningCount,
		isValid: errorCount === 0 && transactions.length > 0
	};
}

/**
 * Repair a parsed report (or raw .QBO/.QFX/.OFX text) into clean QuickBooks OFX 1.02 SGML.
 */
export function repairToQbo(input, options = {}) {
	const report = typeof input === 'string' ? validateQbo(input, options.fileName) : input;
	const intuBid = String(options.intuBid || (report.intuBid && KNOWN_BID_MAP.has(report.intuBid) ? report.intuBid : '3000')).replace(/\D/g, '') || '3000';
	const preset = KNOWN_BID_MAP.get(intuBid) || US_BANK_INTU_BIDS[0];
	const bankId = String(options.bankId || report.bankId || preset.bankId).replace(/\D/g, '').slice(0, 9) || '121000248';
	const accountId = String(options.accountId || report.acctId || '0001').replace(/[^A-Za-z0-9]/g, '').slice(0, 22) || '0001';
	const accountType = (options.accountType || (report.envelopeType === 'UNKNOWN' ? 'CHECKING' : report.envelopeType)).toUpperCase();
	const currency = (options.currency || report.currency || 'USD').toUpperCase();
	const invertSigns = Boolean(options.invertSigns);

	const now = new Date();
	const dtServer = `${now.getUTCFullYear()}${String(now.getUTCMonth() + 1).padStart(2, '0')}${String(now.getUTCDate()).padStart(2, '0')}120000`;

	const dates = report.transactions
		.map((t) => t.dtPosted.slice(0, 8))
		.filter((d) => /^\d{8}$/.test(d))
		.sort();
	const dtStart = (dates[0] || dtServer.slice(0, 8)) + '120000';
	const dtEnd = (dates[dates.length - 1] || dtServer.slice(0, 8)) + '120000';

	const usedFitIds = new Set();
	let net = 0;
	const trnLines = [];

	for (let i = 0; i < report.transactions.length; i++) {
		const tx = report.transactions[i];
		const amt = round2(invertSigns ? -tx.amount : tx.amount);
		net = round2(net + amt);
		const dt = /^\d{8}/.test(tx.dtPosted) ? `${tx.dtPosted.slice(0, 8)}120000` : dtServer;
		const trnType = amt >= 0 ? 'CREDIT' : 'DEBIT';
		const safeName = sanitizeOfx(tx.name || tx.memo || 'TRANSACTION', 32) || 'TRANSACTION';
		const safeMemo = sanitizeOfx(tx.memo || tx.name || '', 255);
		let fitId = (tx.fitId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 32);
		if (!fitId || usedFitIds.has(fitId)) {
			fitId = stableFitId(dt, amt, safeName, i);
		}
		usedFitIds.add(fitId);

		trnLines.push(
			'<STMTTRN>',
			`<TRNTYPE>${trnType}`,
			`<DTPOSTED>${dt}`,
			`<TRNAMT>${amt.toFixed(2)}`,
			`<FITID>${fitId}`,
			`<NAME>${safeName}`,
			...(safeMemo && safeMemo !== safeName ? [`<MEMO>${safeMemo}`] : []),
			'</STMTTRN>'
		);
	}

	const isCc = accountType === 'CREDITCARD';
	const lines = [
		'OFXHEADER:100',
		'DATA:OFXSGML',
		'VERSION:102',
		'SECURITY:NONE',
		'ENCODING:USASCII',
		'CHARSET:1252',
		'COMPRESSION:NONE',
		'OLDFILEUID:NONE',
		'NEWFILEUID:NONE',
		'',
		'<OFX>',
		'<SIGNONMSGSRSV1>',
		'<SONRS>',
		'<STATUS>',
		'<CODE>0',
		'<SEVERITY>INFO',
		'</STATUS>',
		`<DTSERVER>${dtServer}`,
		'<LANGUAGE>ENG',
		`<INTU.BID>${intuBid}`,
		'</SONRS>',
		'</SIGNONMSGSRSV1>',
		...(isCc
			? [
					'<CREDITCARDMSGSRSV1>',
					'<CCSTMTTRNRS>',
					'<TRNUID>1001',
					'<STATUS>',
					'<CODE>0',
					'<SEVERITY>INFO',
					'</STATUS>',
					'<CCSTMTRS>',
					`<CURDEF>${currency}`,
					'<CCACCTFROM>',
					`<ACCTID>${accountId}`,
					'</CCACCTFROM>'
				]
			: [
					'<BANKMSGSRSV1>',
					'<STMTTRNRS>',
					'<TRNUID>1001',
					'<STATUS>',
					'<CODE>0',
					'<SEVERITY>INFO',
					'</STATUS>',
					'<STMTRS>',
					`<CURDEF>${currency}`,
					'<BANKACCTFROM>',
					`<BANKID>${bankId}`,
					`<ACCTID>${accountId}`,
					`<ACCTTYPE>${accountType === 'SAVINGS' ? 'SAVINGS' : 'CHECKING'}`,
					'</BANKACCTFROM>'
				]),
		'<BANKTRANLIST>',
		`<DTSTART>${dtStart}`,
		`<DTEND>${dtEnd}`,
		...trnLines,
		'</BANKTRANLIST>',
		'<LEDGERBAL>',
		`<BALAMT>${net.toFixed(2)}`,
		`<DTASOF>${dtEnd}`,
		'</LEDGERBAL>',
		...(isCc
			? ['</CCSTMTRS>', '</CCSTMTTRNRS>', '</CREDITCARDMSGSRSV1>']
			: ['</STMTRS>', '</STMTTRNRS>', '</BANKMSGSRSV1>']),
		'</OFX>',
		''
	];

	return lines.join('\r\n');
}
