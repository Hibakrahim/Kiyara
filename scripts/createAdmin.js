/**
 * Idempotent CLI script to create (or promote) the first admin account.
 *
 * Usage:
 *   node scripts/createAdmin.js --email admin@kiyara.com --password Admin@123 --firstName Admin --lastName User
 *
 * Running it again with the same email is safe: if the user already
 * exists it is promoted to ADMIN and its password is left untouched
 * unless --password is passed again, in which case it's reset.
 */

const path = require("path");
const dotenv = require("dotenv");
dotenv.config({ path: path.join(__dirname, "..", ".env") });

const mongoose = require("mongoose");
const bcrypt = require("bcrypt");
const User = require("../models/user/userModel");

const parseArgs = () => {
    const args = {};
    const argv = process.argv.slice(2);
    for (let i = 0; i < argv.length; i += 1) {
        if (argv[i].startsWith("--")) {
            const key = argv[i].slice(2);
            const value = argv[i + 1] && !argv[i + 1].startsWith("--") ? argv[i + 1] : true;
            args[key] = value;
            if (value !== true) i += 1;
        }
    }
    return args;
};

const run = async () => {
    const args = parseArgs();

    const email = (args.email || "").toLowerCase().trim();
    const password = args.password;
    const firstName = args.firstName || "Admin";
    const lastName = args.lastName || "User";

    if (!email || !password) {
        console.error("Usage: node scripts/createAdmin.js --email <email> --password <password> [--firstName <name>] [--lastName <name>]");
        process.exit(1);
    }

    if (!process.env.MONGO_URI) {
        console.error("MONGO_URI is not set. Make sure your .env file exists.");
        process.exit(1);
    }

    await mongoose.connect(process.env.MONGO_URI);

    let user = await User.findOne({ email });
    const hashedPassword = await bcrypt.hash(password, 10);

    if (user) {
        user.role = "ADMIN";
        user.isActive = true;
        user.password = hashedPassword;
        await user.save();
        console.log(`Existing user "${email}" promoted to ADMIN and password updated.`);
    } else {
        user = await User.create({
            firstName,
            lastName,
            email,
            password: hashedPassword,
            role: "ADMIN",
            authProvider: "LOCAL",
            isEmailVerified: true,
            isActive: true,
        });
        console.log(`Admin account created for "${email}".`);
    }

    await mongoose.disconnect();
    process.exit(0);
};

run().catch((error) => {
    console.error("Failed to create admin:", error);
    process.exit(1);
});
