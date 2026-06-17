const PDFDocument = require("pdfkit");

exports.generateOfferPDF = (offer, res) => {
  const doc = new PDFDocument({ margin: 50 });

  doc.pipe(res);

  // ── Header ──
  doc
    .fillColor("#444444")
    .fontSize(20)
    .text("Job Offer Letter", { align: "center" })
    .moveDown();

  doc
    .strokeColor("#aaaaaa")
    .lineWidth(1)
    .moveTo(50, 100)
    .lineTo(550, 100)
    .stroke()
    .moveDown(2);

  // Date
  doc
    .fillColor("#444444")
    .fontSize(10)
    .text(`Date: ${new Date().toLocaleDateString()}`, { align: "right" })
    .moveDown();

  // Candidate details
  doc
    .fontSize(12)
    .text("To,", { underline: true })
    .text(offer.candidateName)
    .text(offer.candidateEmail)
    .moveDown();

  doc
    .fontSize(16)
    .fillColor("#222222")
    .text(`Subject: Offer for the position of ${offer.jobTitle}`, { bold: true })
    .moveDown();

  // Body
  doc
    .fillColor("#444444")
    .fontSize(12)
    .text(`Dear ${offer.candidateName},`)
    .moveDown()
    .text(
      `We are pleased to offer you the position of ${offer.jobTitle} at our organization. ` +
        "Your skills and experience were highly impressive, and we believe you will be a valuable addition to our team."
    )
    .moveDown();

  // Optional recruiter notes
  if (offer.notes) {
    doc.text(offer.notes).moveDown();
  }

  // Compensation details
  doc
    .fillColor("#222222")
    .fontSize(14)
    .text("Compensation Details", { underline: true })
    .moveDown(0.5);

  const startX = 50;
  let currentY = doc.y;

  doc.fontSize(12).fillColor("#444444");

  const fields = [
    ["Annual Base Salary", `$${Number(offer.salary).toLocaleString()}`],
    ["Sign-on Bonus", offer.bonus > 0 ? `$${Number(offer.bonus).toLocaleString()}` : "N/A"],
    ["Equity / Stock Options", offer.equity || "N/A"],
    ["Tentative Start Date", new Date(offer.start_date).toLocaleDateString()],
  ];

  fields.forEach(([label, value]) => {
    doc.text(label, startX, currentY);
    doc.text(value, startX + 220, currentY);
    currentY += 22;
  });

  doc.moveDown(2);

  // Footer text
  doc
    .fillColor("#444444")
    .fontSize(12)
    .text(
      "Please review the terms and use the candidate portal link to accept or decline this offer. " +
        "We look forward to welcoming you to the team!"
    )
    .moveDown(2);

  doc.text("Sincerely,").text("The Hiring Team").text("Hiring Platform Corp");

  // ── Digital Signature Block (only on signed offers) ──
  if (offer.offer_status === "accepted" && offer.signature_name) {
    doc.moveDown(2);
    doc
      .strokeColor("#cccccc")
      .lineWidth(1)
      .moveTo(50, doc.y)
      .lineTo(550, doc.y)
      .stroke()
      .moveDown();

    doc
      .fillColor("#222222")
      .fontSize(13)
      .text("Digital Acceptance", { underline: true })
      .moveDown(0.5);

    doc
      .fillColor("#444444")
      .fontSize(11)
      .text(`Signed by: ${offer.signature_name}`)
      .text(`Signature date: ${new Date(offer.signed_at).toLocaleString()}`)
      .text("This offer was digitally accepted via the Hiring Platform candidate portal.");
  }

  doc.end();
};
