const sendMail = jest.fn().mockResolvedValue({ messageId: "test-id" });
const createTransport = jest.fn().mockReturnValue({ sendMail });

export default { createTransport };
export { sendMail as __sendMail };
