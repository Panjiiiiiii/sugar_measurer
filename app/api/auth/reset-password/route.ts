// SECURITY: the previous implementation let anyone reset any user's password
// with only an email address. That behavior has been removed. Password reset
// now requires a single-use token delivered by email (implemented separately).

export async function POST() {
  return Response.json(
    { message: "Token reset tidak valid atau sudah kedaluwarsa" },
    { status: 400 }
  );
}
