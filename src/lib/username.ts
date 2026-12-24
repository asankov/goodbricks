// HTML patterns match the full input automatically. Keep hyphens escaped for HTML's v flag.
export const usernamePattern = String.raw`(?!.*\.\.)[a-zA-Z0-9_\-][a-zA-Z0-9_.\-]{1,30}[a-zA-Z0-9_\-]`
export const validUsername = new RegExp(`^${usernamePattern}$`)
export const profilePath = new RegExp(`^/@(${usernamePattern})/?$`)
export const profileApiPath = new RegExp(`^/api/profiles/(${usernamePattern})$`)
