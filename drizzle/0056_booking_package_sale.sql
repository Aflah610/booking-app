-- CCD sell a package by QR while booking: the booking's QR charges the package price and, once paid, the package is
-- the client's with its first credit used for this session.
ALTER TABLE "booking" ADD COLUMN "package_to_sell_id" uuid REFERENCES "package"("id");
--> statement-breakpoint
ALTER TABLE "booking" ADD COLUMN "package_sold_at" timestamp with time zone;
