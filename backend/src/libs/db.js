import mongoose from "mongoose";

export const connectDB = async () => {
  try {
    await mongoose.connect(process.env.MONGODB_CONNECTIONSTRING, {
      serverSelectionTimeoutMS: 10_000,
      maxPoolSize: 20,
    });
    console.log("DB Connected!");
  } catch (error) {
    console.error("Failed to connect to MongoDB:", error);
    process.exit(1);
  }
};
