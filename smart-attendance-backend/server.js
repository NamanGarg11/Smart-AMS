import 'dotenv/config';
import connectDB from './config/database.js';
import { createApp } from './app.js';

const app = createApp();
const port = process.env.PORT || 5000;
await connectDB();
app.listen(port, () => console.log(`Server running on port ${port}`));
