/** JSON.parse que dice de dónde venía el texto cuando no es válido. */
module.exports = function parseJson(text, source) {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new Error(`${source} is not valid JSON: ${error.message}\n${text.slice(0, 200)}`);
  }
};
