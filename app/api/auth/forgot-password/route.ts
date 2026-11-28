// SECURITY: this endpoint must never reveal whether an email is registered.
// It always returns the same 200 response.

const GENERIC_MESSAGE =
  "Jika email terdaftar, tautan reset password akan dikirim ke email tersebut.";

export async function POST() {
  return Response.json({ statusCode: 200, message: GENERIC_MESSAGE }, { status: 200 });
}
