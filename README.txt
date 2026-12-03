CONVERGE - YOUR OWN DEVELOPMENT DATABASE
=========================================

This folder has a private copy of the Converge database for your own PC.
Nothing you do with it reaches the live system.

  converge_dev.dump   the database copy (PostgreSQL 18 backup file)
  appsettings.json    server settings for your PC


1. WHAT YOU NEED
   - PostgreSQL 18 (https://www.postgresql.org/download/windows/).
     Note the password you choose for the "postgres" user during setup.
   - .NET 10 SDK and Node.js, to run the Converge code.


2. LOAD THE DATABASE (PowerShell, from this folder)

   & "C:\Program Files\PostgreSQL\18\bin\createdb.exe" -U postgres converge_dev
   & "C:\Program Files\PostgreSQL\18\bin\pg_restore.exe" -U postgres -d converge_dev --no-owner converge_dev.dump

   Enter your own postgres password when asked.


3. SETTINGS
   Copy appsettings.json into the converge_server folder of the code.
   Open it and replace YOUR_OWN_POSTGRES_PASSWORD with your postgres password.
   Do not create a .env file unless you are given keys of your own.


4. LOG IN
   Start the server and the frontend as usual, then log in with any of:

     admin       (admin)
     salesteam   (sales)
     purchasing  (purchasing)
     inventory   (inventory)
     admin02     (engineer)

   Password for every account:  Dev-53MbbHfWHp


5. WHAT IS NOT INCLUDED
   - No Odoo connection, and no copy of Odoo's sales orders.
   - No email, SMS, Google Sheets/Drive or AI (Groq) keys. Those features
     report "not configured", which is expected.
   - All email addresses were replaced with name@example.invalid and staff
     phone numbers were removed, so nothing can be sent to real people.
     Client names, addresses, quotations, products and purchase records
     are real company data: keep them on your PC and do not share them.


6. START OVER
   To reset your copy to this snapshot:

   & "C:\Program Files\PostgreSQL\18\bin\dropdb.exe" -U postgres converge_dev

   then repeat step 2.
