-- Rush: an admin's suggestion on a PNM ("send to interview" or "walk out"). A top admin makes the final call.
ALTER TABLE rush_pnms ADD COLUMN flag TEXT;
ALTER TABLE rush_pnms ADD COLUMN flag_by INTEGER;
