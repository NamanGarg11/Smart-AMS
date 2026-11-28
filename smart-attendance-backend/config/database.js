import mongoose from 'mongoose';

// Startup owns failure handling and shutdown; never exit from a DB helper.
const connectDB = () => mongoose.connect(process.env.MONGODB_URI, {
  serverSelectionTimeoutMS: 5000,
  connectTimeoutMS: 5000,
  bufferCommands: false,
  autoIndex: false, // Index changes are explicit audited migrations, never a startup side effect.
});

mongoose.connection.on('error', error => {
  console.error('Database connection failed', { code: error.code || error.name });
});

export default connectDB;
