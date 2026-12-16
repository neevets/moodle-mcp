#!/usr/bin/env node
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { configuration, createApi } from './api.js';
import { createServer } from './server.js';

const settings = configuration();
const server = createServer(createApi(settings), settings.MOODLE_COURSE_ID);
await server.connect(new StdioServerTransport());
