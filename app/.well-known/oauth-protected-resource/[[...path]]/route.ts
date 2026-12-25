/** Tells Claude where to sign in for /mcp (RFC 9728): the OAuth server of Supabase Auth. */
export async function GET(req: Request) {
  return Response.json({
    resource: `${new URL(req.url).origin}/mcp`,
    authorization_servers: [`${process.env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1`],
    bearer_methods_supported: ['header'],
    scopes_supported: ['email'],
    resource_name: 'Terapi Medya',
  })
}
