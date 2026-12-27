// Rules that hang on who somebody is. Sessions that started before a rename still use the old names, so both count.
/** Somebody who judges a change: pushes nothing, and the code stands still meanwhile. */
export const judges = (role: string) => /review|quality|architect|^(dba|security|infra([ /-]aws)?)$/i.test(role);
/** The one who tries the running app. No change goes on without this verdict. */
export const triesTheApp = (role: string) => /^(reviewer([ /-]tester)?|principal[ -]quality[ -]engineer)$/i.test(role);
