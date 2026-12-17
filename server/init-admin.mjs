import { writeFile } from 'node:fs/promises'
import { makeAccount } from './auth.mjs'

// Accept a single username and password on stdin, never in arguments or logs.
let input = ''
process.stdin.setEncoding('utf8')
for await (const chunk of process.stdin) {
  input += chunk
  if (input.length > 1024) throw Error('账号配置过长')
}
const fields = input.replace(/\r\n/g,'\n').replace(/\n$/, '').split('\n')
if (fields.length !== 2) throw Error('需要账号和密码各一行')
const account = await makeAccount(...fields)
await writeFile(process.env.ADMIN_ACCOUNT_FILE ?? '/run/auth/account.json', JSON.stringify(account), {flag:'wx', mode:0o600})
