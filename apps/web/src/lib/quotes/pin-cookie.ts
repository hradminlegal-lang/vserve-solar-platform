export const pinCookie = (token: string) => `vs_pp_${token.slice(0, 12)}`;
