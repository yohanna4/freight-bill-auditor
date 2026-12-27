/** Makes the sample PDFs: npm run samples:make */
import { execFileSync } from 'node:child_process';
import { createWriteStream, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { finished } from 'node:stream/promises';
import PDFDocument from 'pdfkit';
import { otherEmails } from '../samples/other-emails.js';
import { demoBills, demoReplies, lateProof } from '../samples/demo-texts.js';
import { partlyAgree, replySamples } from '../samples/replies.js';
import { carriers, samples, type SampleBill, type SampleProof } from '../samples/samples.js';

const folder = join(import.meta.dirname, '../samples/pdfs');
const FIXED_DATE = new Date('2026-12-26T00:00:00Z');

async function write(path: string, draw: (doc: PDFKit.PDFDocument) => void) {
  const doc = new PDFDocument({ size: 'LETTER', margin: 60, info: { CreationDate: FIXED_DATE, ModDate: FIXED_DATE } });
  const file = createWriteStream(path);
  doc.pipe(file);
  draw(doc);
  doc.end();
  await finished(file);
}

const nameOf = (id: string) => carriers.find((carrier) => carrier.id === id)?.name ?? id;

function drawBill(doc: PDFKit.PDFDocument, bill: SampleBill) {
  const company = nameOf(bill.carrierId);
  const row = (label: string, amount: string, bold = false) => {
    const y = doc.y;
    doc.font(bold ? 'Helvetica-Bold' : 'Helvetica').text(label, 60, y);
    doc.text(amount, 400, y, { width: 150, align: 'right' }).moveDown(0.6);
  };
  if (bill.layout === 'table') {
    doc.font('Helvetica-Bold').fontSize(22).text(company).fontSize(11).font('Helvetica').moveDown();
    doc.text(`Invoice number: ${bill.billNumber}`).text(`Load number: ${bill.loadNumber}`).text('Bill to: Miller Supply Co.').moveDown(2);
    row('Description', 'Amount (USD)', true);
    for (const item of bill.lines) row(item.name, `$${item.amount}`);
    doc.moveTo(60, doc.y).lineTo(550, doc.y).stroke().moveDown(0.6);
    row('Total due', `$${bill.total}`, true);
  } else if (bill.layout === 'letter') {
    doc.font('Times-Roman').fontSize(12).text(company, { align: 'right' }).moveDown(2);
    doc.text('Miller Supply Co.').moveDown().text(`Re: our invoice ${bill.billNumber}, your load ${bill.loadNumber}`).moveDown();
    doc.text('We have completed this delivery. Our charges are:').moveDown();
    for (const item of bill.lines) doc.text(`${item.name}: ${item.amount}`);
    doc.moveDown().text(`Amount payable: USD ${bill.total}`).moveDown().text('Payment terms: 30 days. Thank you for your business.');
  } else {
    doc.font('Courier-Bold').fontSize(14).text(company.toUpperCase()).font('Courier').fontSize(10);
    doc.text(`INV# ${bill.billNumber}   LOAD# ${bill.loadNumber}   CUSTOMER: MILLER SUPPLY CO.`).moveDown();
    for (const item of bill.lines) doc.text(`${item.name.toUpperCase().padEnd(30, '.')} ${item.amount}`);
    doc.text('-'.repeat(42)).text(`${'BALANCE DUE'.padEnd(30, '.')} ${bill.total}`);
  }
  if (bill.note) doc.moveDown(2).fontSize(8).font('Helvetica').text(bill.note, 60);
}

function drawProof(doc: PDFKit.PDFDocument, proof: SampleProof, company: string) {
  doc.font('Helvetica-Bold').fontSize(18).text('PROOF OF DELIVERY').font('Helvetica').fontSize(11).moveDown();
  doc.text(`Trucking company: ${company}`).text(`Load number: ${proof.loadNumber}`).text(`Delivered on: ${proof.delivered}`);
  doc.text('Condition: received in good order').text('Signed by: D. Harris, receiving').moveDown(2);
  doc.moveTo(60, doc.y).bezierCurveTo(90, doc.y - 30, 110, doc.y + 20, 150, doc.y - 10).stroke();
}

for (const sample of samples) {
  const billPath = join(folder, `${sample.id}-bill.pdf`);
  if (sample.bill.scanned) {
    // A picture of the page, so the PDF has no text. Uses the macOS image tool.
    const temporary = mkdtempSync(join(tmpdir(), 'scan-'));
    await write(join(temporary, 'page.pdf'), (doc) => drawBill(doc, sample.bill));
    execFileSync('sips', ['-s', 'format', 'jpeg', join(temporary, 'page.pdf'), '--out', join(temporary, 'page.jpg')], { stdio: 'ignore' });
    await write(billPath, (doc) => void doc.image(join(temporary, 'page.jpg'), 0, 0, { fit: [612, 792] }));
    rmSync(temporary, { recursive: true });
  } else {
    await write(billPath, (doc) => drawBill(doc, sample.bill));
  }
  const { proof } = sample;
  if (proof) await write(join(folder, `${sample.id}-proof.pdf`), (doc) => drawProof(doc, proof, nameOf(sample.bill.carrierId)));
}
const drawLines = (lines: string[]) => (doc: PDFKit.PDFDocument) => { for (const text of lines) doc.fontSize(12).text(text).moveDown(0.5); };
for (const { id, file } of otherEmails) if (file) await write(join(folder, `${id}.pdf`), drawLines(file.lines));
for (const { id, bill } of replySamples) await write(join(folder, `${id}-bill.pdf`), (doc) => drawBill(doc, bill));
await write(join(folder, partlyAgree.receipt.filename), drawLines(partlyAgree.receipt.lines));
await write(join(folder, lateProof.filename), (doc) => drawProof(doc, lateProof, nameOf('harbor-road')));
// The server reads this file, because the samples themselves are not part of the built server.
writeFileSync(join(folder, '../demo-emails.json'), `${JSON.stringify({ bills: demoBills, replies: demoReplies }, null, 2)}\n`);
console.log(`Made PDFs for ${samples.length + otherEmails.length} sample emails`);
