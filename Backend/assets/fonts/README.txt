Fonts embedded in the PDFs the server draws (src/utils/pdfText.js).

Mukta-Devanagari-Regular.woff, Mukta-Devanagari-Bold.woff
  Mukta by Ek Type, the Devanagari subset, weights 400 and 700. Copied unchanged from the
  npm package @fontsource/mukta 5.3.0 (files/mukta-devanagari-400-normal.woff and
  files/mukta-devanagari-700-normal.woff), which the frontend already depends on.
  Licence: SIL Open Font License 1.1 (OFL.txt in this folder). The licence allows embedding
  in documents and redistribution with this notice.

These two files are what make Nepali receipts possible: PDFKit shapes Devanagari (conjuncts,
matras, reph) through fontkit when it is given a font with the OpenType tables for it, and
these have them. They hold Devanagari only: Latin letters and digits in the same line are
drawn with the PDF's built-in Helvetica. If either file is missing the server still starts
and every PDF is drawn in English, as before.
