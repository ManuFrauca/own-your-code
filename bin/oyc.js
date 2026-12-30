#!/usr/bin/env node
const { markAsked } = require('../lib/state')
const [cmd, ...revs] = process.argv.slice(2)
const fail = msg => { process.stderr.write(msg + '\n'); process.exit(1) }

if (cmd !== 'asked') fail('usage: oyc.js asked [<commit>…]')
try { process.stdout.write(JSON.stringify({ asked: markAsked(process.cwd(), revs.length ? revs : ['HEAD']).length }) + '\n') } catch (e) { fail(e.message) }
