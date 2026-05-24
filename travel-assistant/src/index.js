'use strict';

require('dotenv').config();

const express = require('express');
const cors = require('cors');
const path = require('path');
const chatRoutes = require('./routes/chat');

if (!process.env.GROQ_API_KEY) {
  console.error('ERROR: GROQ_API_KEY is not set. Copy .env.example to .env and add your key.');
  process.exit(1);
}

const app = express();
const PORT = process.env.PORT || 3000;

app.use(cors());
app.use(express.json());
app.use(express.static(path.join(__dirname, '../public')));

app.use('/api', chatRoutes);

app.listen(PORT, () => {
  console.log(`\nTravel Assistant running at http://localhost:${PORT}\n`);
});
