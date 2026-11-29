export class RightsError extends Error {
    code;
    constructor(message, code) {
        super(message);
        this.code = code;
        this.name = "RightsError";
    }
}
//# sourceMappingURL=errors.js.map