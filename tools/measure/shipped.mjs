#!/usr/bin/env node
// yt shipped <video id or link> | --clear: see measure.mjs.
import { main } from './measure.mjs';

main('shipped', process.argv.slice(2));
