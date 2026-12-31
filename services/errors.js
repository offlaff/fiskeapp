// An error the user may see. The API sends its status, code and message, and
// for a form also which fields are wrong: { weight: "Vekten må være …" }.
class AppError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

module.exports = { AppError };
