import { join } from 'node:path';

export function isolated(home, env) {
  return {
    ...(process.platform==='win32' ? {SystemRoot:env.SystemRoot,USERPROFILE:home,APPDATA:home,LOCALAPPDATA:home} : {}),
    // Print web challenges and let npm poll without invoking a platform shell.
    npm_config_browser:'false',
    HOME:home, TMP:home, TEMP:home, TMPDIR:home,
    PATH:process.platform==='win32' ? join(env.SystemRoot,'System32') : '/usr/bin:/bin',
    npm_config_userconfig:join(home,'user.ini'), npm_config_globalconfig:join(home,'global.ini'),
    npm_config_cache:join(home,'cache'), npm_config_logs_max:'0', npm_config_update_notifier:'false',
    npm_config_fetch_retries:'0', npm_config_ignore_scripts:'true', npm_config_registry:'https://registry.npmjs.org/',
  };
}
