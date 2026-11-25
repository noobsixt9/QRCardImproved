/*
 * English text for a file that was picked but cannot be used: the sentences for the
 * results of checkFile() in lib/file-check.js, shared by every upload control.
 * upload.ne.js carries the same keys. File types and extensions stay in Latin letters.
 */
export default {
  "problem.missing": "No file was chosen.",
  "problem.nameInvalid": "This file's name has characters that are not accepted, such as a slash, two dots in a row or hidden characters. Rename the file and try again.",
  "problem.nameTooLong": "This file's name is longer than {max} characters. Give it a shorter name and try again.",
  "problem.doubleExtension": "File names with two extensions, such as photo.php.jpg, are not accepted. Rename the file and try again.",
  "problem.extension.image": "This file's name does not end in .jpg, .jpeg, .png or .webp. Choose a JPEG, PNG or WebP image.",
  "problem.extension.pdf": "This file's name does not end in .pdf. Choose a PDF file.",
  "problem.extension.list": "This file's name does not end in .csv, .tsv or .txt. Choose a CSV or TSV file.",
  "problem.extension.design": "This file's name does not end in .png, .jpg, .jpeg, .webp or .svg. Choose a PNG, JPEG, WebP or SVG image.",
  "problem.empty": "This file is empty. Choose another one.",
  "problem.tooLarge.image": "That image is larger than {max}. Choose a smaller one.",
  "problem.tooLarge.pdf": "That PDF is larger than {max}. Choose a smaller one.",
  "problem.tooLarge.file": "That file is larger than {max}. Choose a smaller one.",
  "problem.type.image": "Choose a JPEG, PNG or WebP image.",
  "problem.type.pdf": "Choose a PDF file.",
  "problem.type.list": "Choose a CSV or TSV file.",
  "problem.type.design": "Choose a PNG, JPEG, WebP or SVG image.",
  "problem.content.image": "This file is named like a photo but is not one. Choose a JPEG, PNG or WebP image.",
  "problem.content.pdf": "This file is named like a PDF but is not one. Choose a real PDF file.",
  "problem.content.list": "This file is not plain text. Save the list as a CSV file and try again.",
  "problem.content.renamed": "This file's name ends in .{named}, but it is really a {actual} file. Rename it to end in .{suggested} and try again.",
  "problem.markup.image": "This is an SVG, HTML or XML file, not a photo. Choose a JPEG, PNG or WebP image.",
  "problem.markup.pdf": "This is an SVG, HTML or XML file, not a PDF. Choose a PDF file.",
  "problem.notReadable": "This file could not be read. Try again, or choose another file.",
}
