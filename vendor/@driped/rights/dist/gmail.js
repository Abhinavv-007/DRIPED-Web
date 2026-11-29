export function gmailComposeUrl(input) {
    const parameters = new URLSearchParams({
        view: "cm",
        fs: "1",
        to: input.to,
        su: input.subject,
        body: input.body
    });
    const url = `https://mail.google.com/mail/?${parameters.toString()}`;
    return url.length > 8000 ? { tooLong: true } : { url };
}
export function sentMessageQuery(token) {
    return `in:sent subject:"${token}"`;
}
//# sourceMappingURL=gmail.js.map