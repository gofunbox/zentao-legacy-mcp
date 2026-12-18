import getpass
import json
import os
import pathlib
import tempfile
from urllib.parse import urlsplit

root = pathlib.Path.home() / '.config' / 'zentao-legacy-mcp'
url = input('禅道根地址（如 https://example.org/zentao/）: ').strip()
site = urlsplit(url)
local = site.hostname in ('localhost', '127.0.0.1') and site.scheme == 'http'
if (not site.hostname or (site.scheme != 'https' and not local) or site.username
        or site.password or site.query or site.fragment or site.path.endswith(('.html', '.php'))):
    raise SystemExit('请填写禅道 HTTPS 根地址，不含登录页、账号或查询参数')
config = {'url': url}
print('凭据将明文保存到仅当前用户可读的本地配置。')
account = input('禅道账号（按回车改用 zentaosid）: ').strip()
if account:
    config['account'] = account
    config['password'] = getpass.getpass('禅道密码: ')
else:
    config['sid'] = getpass.getpass('zentaosid 值: ').strip()
if not (config.get('password') or config.get('sid')):
    raise SystemExit('未保存空凭据')
root.mkdir(mode=0o700, parents=True, exist_ok=True)
with tempfile.NamedTemporaryFile('w', dir=root, delete=False) as f:
    json.dump(config, f)
os.replace(f.name, root / 'config.json')
print('配置已保存，请重启 MCP。')
