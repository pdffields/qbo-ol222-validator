import assert from 'node:assert/strict';
import test from 'node:test';
import { US_BANK_INTU_BIDS, repairToQbo, validateQbo } from '../src/index.js';

const BROKEN_QFX_XML = `<?xml version="1.0" encoding="UTF-8"?>
<?OFX OFXHEADER="200" VERSION="202" SECURITY="NONE" OLDFILEUID="NONE" NEWFILEUID="NONE"?>
<OFX>
<SIGNONMSGSRSV1><SONRS><STATUS><CODE>0</CODE><SEVERITY>INFO</SEVERITY></STATUS><DTSERVER>20261201120000</DTSERVER><LANGUAGE>ENG</LANGUAGE><INTU.USERID>quicken-user</INTU.USERID></SONRS></SIGNONMSGSRSV1>
<BANKMSGSRSV1><STMTTRNRS><TRNUID>1</TRNUID><STATUS><CODE>0</CODE><SEVERITY>INFO</SEVERITY></STATUS><STMTRS><CURDEF>USD</CURDEF>
<BANKACCTFROM><BANKID>021000021</BANKID><ACCTID>4821</ACCTID><ACCTTYPE>CHECKING</ACCTTYPE></BANKACCTFROM>
<BANKTRANLIST><DTSTART>20261101120000</DTSTART><DTEND>20261130120000</DTEND>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261102120000</DTPOSTED><TRNAMT>125.00</TRNAMT><FITID>TX01</FITID><NAME>AT&T *WIRELESS & FIBER</NAME></STMTTRN>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261105120000</DTPOSTED><TRNAMT>89.50</TRNAMT><FITID>TX01</FITID><NAME>DELTA > ATLANTA</NAME></STMTTRN>
<STMTTRN><TRNTYPE>CREDIT</TRNTYPE><DTPOSTED>20261110120000</DTPOSTED><TRNAMT>40.00</TRNAMT><FITID>TX03</FITID><NAME>AMAZON WEB SERVICES CLOUD HOSTING ACCOUNT</NAME></STMTTRN>
</BANKTRANLIST></STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

test('detects OL-222 XML header, missing INTU.BID, unescaped &, duplicate FITID, and Quicken tags', () => {
	const report = validateQbo(BROKEN_QFX_XML, 'amex-credit-card.qfx');
	assert.equal(report.transactionCount, 3);
	assert.equal(report.isXmlOfx2, true);
	assert.equal(report.hasQuickenUserId, true);
	assert.equal(report.isValid, false);
	assert.ok(report.issues.some((i) => i.code === 'OL-222'));
	assert.ok(report.issues.some((i) => i.code === 'OL-332'));
	assert.ok(report.issues.some((i) => i.code === 'FITID-DUP'));
	assert.ok(report.issues.some((i) => i.code === 'QFX-SOURCE'));
	assert.ok(report.issues.some((i) => i.code === 'SIGNS'));
});

test('repairs broken OFX 2.x QFX into valid QuickBooks OFX 1.02 SGML with zero errors', () => {
	const repaired = repairToQbo(BROKEN_QFX_XML, {
		intuBid: '3101',
		accountType: 'CREDITCARD',
		invertSigns: true
	});
	assert.ok(repaired.startsWith('OFXHEADER:100'));
	assert.ok(repaired.includes('<INTU.BID>3101'));
	assert.ok(repaired.includes('<CREDITCARDMSGSRSV1>'));
	assert.ok(repaired.includes('AT&amp;T *WIRELESS &amp; FIBER'));
	assert.ok(!repaired.includes('INTU.USERID'));
	assert.ok(!repaired.includes('<?xml'));

	const recheck = validateQbo(repaired, 'repaired.qbo');
	assert.equal(recheck.errorCount, 0);
	assert.equal(recheck.isValid, true);
	assert.equal(recheck.transactionCount, 3);
	assert.equal(recheck.transactions[0].amount, -125);
});

test('ships 12 verified US bank INTU.BID presets', () => {
	assert.equal(US_BANK_INTU_BIDS.length, 12);
	const bids = new Set(US_BANK_INTU_BIDS.map((b) => b.intuBid));
	for (const expected of ['3000', '10898', '5959', '1009', '24909', '6812', '6209', '3101', '7101', '147', '12103', '70860']) {
		assert.ok(bids.has(expected), `Missing INTU.BID ${expected}`);
	}
});
