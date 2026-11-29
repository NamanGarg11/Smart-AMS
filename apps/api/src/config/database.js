import mongoose from 'mongoose';

export const DATABASE_MAX_TIME_MS = 3000;

// Startup owns failure handling and shutdown; never exit from a DB helper.
const connectDB = (uri = process.env.MONGODB_URI) => {
  const query = typeof uri === 'string' && uri.includes('?') ? uri.slice(uri.indexOf('?') + 1) : '';
  if ([...new URLSearchParams(query).keys()].some(key => ['timeoutms', 'timeoutmode'].includes(key.toLowerCase()))) {
    // These deprecated driver options must not silently disable stage limits.
    throw new Error('MONGODB_URI must not set timeoutMS or timeoutMode; use the application database stage limits');
  }
  // Mongoose maps this connection default onto supported query/aggregation
  // commands. It does not bound an entire handler, transaction or document save.
  mongoose.connection.set('maxTimeMS', DATABASE_MAX_TIME_MS);
  return mongoose.connect(uri, {
    serverSelectionTimeoutMS: 5000,
    connectTimeoutMS: 5000,
    waitQueueTimeoutMS: 1000,
    socketTimeoutMS: 5000,
    bufferCommands: false,
    autoIndex: false, // Index changes are explicit audited migrations, never a startup side effect.
  });
};

mongoose.connection.on('error', error => {
  console.error('Database connection failed', { code: error.code || error.name });
});

export default connectDB;
