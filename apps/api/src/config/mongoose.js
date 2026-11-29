import mongoose from 'mongoose';
import { requestBudgetPlugin } from '../utils/requestBudget.js';

// Every application schema imports this configured singleton before compilation.
// Registering middleware later would leave previously compiled models unguarded.
mongoose.plugin(requestBudgetPlugin);
export default mongoose;
