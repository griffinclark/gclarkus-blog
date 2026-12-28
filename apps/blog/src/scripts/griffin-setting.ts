/* What the visitor last chose for the griffin animation, kept in a cookie. */
export type GriffinSetting = 'on' | 'paused' | 'off';

const COOKIE = 'gc-griffin-animation';
const YEAR = 365 * 24 * 60 * 60;

export function readSetting(cookies: string) {
  const match = cookies.match(new RegExp(`(?:^|; )${COOKIE}=(on|paused|off)(?:;|$)`));
  return (match?.[1] ?? null) as GriffinSetting | null;
}

export function settingCookie(setting: GriffinSetting, secure: boolean) {
  return `${COOKIE}=${setting}; Path=/; Max-Age=${YEAR}; SameSite=Lax${secure ? '; Secure' : ''}`;
}
