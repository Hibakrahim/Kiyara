const passport = require("passport");
const GoogleStrategy = require("passport-google-oauth20").Strategy;
const User = require("../models/user/userModel");

passport.use(
    new GoogleStrategy(
        {
            clientID: process.env.GOOGLE_CLIENT_ID,
            clientSecret: process.env.GOOGLE_CLIENT_SECRET,
            callbackURL: process.env.GOOGLE_CALLBACK_URL || "/auth/google/callback",
        },
        async (accessToken, refreshToken, profile, done) => {
            try {
                const email = profile.emails && profile.emails[0] ? profile.emails[0].value.toLowerCase() : null;

                if (!email) {
                    return done(null, false, { message: "Google account has no email" });
                }

                let user = await User.findOne({ email });

                if (user) {
                    if (user.role !== "USER") {
                        return done(null, false, { message: "This account cannot sign in with Google." });
                    }

                    if (!user.isActive) {
                        return done(null, false, { message: "Your account has been blocked by admin. Please contact support." });
                    }

                    // existing local account signing in with Google for the first time
                    if (!user.googleId) {
                        user.googleId = profile.id;
                        user.isEmailVerified = true;
                        await user.save();
                    }
                    return done(null, user);
                }

                // Google returns structured name parts (profile.name.givenName /
                // familyName) — fall back to splitting displayName only if those
                // are missing, since firstName/lastName are required fields on
                // the User schema (there is no "fullName" field to store into).
                let firstName = profile.name && profile.name.givenName;
                let lastName = profile.name && profile.name.familyName;

                if (!firstName) {
                    const parts = (profile.displayName || "KIYARA Member").trim().split(/\s+/);
                    firstName = parts[0];
                    lastName = lastName || parts.slice(1).join(" ") || "Member";
                } else if (!lastName) {
                    lastName = "Member";
                }

                user = await User.create({
                    firstName,
                    lastName,
                    email,
                    googleId: profile.id,
                    authProvider: "GOOGLE",
                    isEmailVerified: true,
                    avatar: profile.photos && profile.photos[0] ? profile.photos[0].value : "",
                    role: "USER",
                    isActive: true,
                });

                return done(null, user);
            } catch (error) {
                return done(error, null);
            }
        }
    )
);

module.exports = passport;
