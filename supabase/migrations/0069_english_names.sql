-- İngilizce adlar: hizmetler için yeni alan, tanım listeleri için doldurma.
alter table services add column if not exists name_en text;

-- Zaten İngilizce olanlar (departmanlar, Texas) aynı ad.
update lookups set name_en = name where type in ('department', 'city') and coalesce(name_en, '') = '';
update lookups set name_en = 'Advertising Agent - Signage' where type = 'department' and name = 'Reklamcı - Tabela';

update lookups l set name_en = v.en from (values
  (111,'Membership Dues'),(113,'Domain / Hosting Purchases'),(115,'Vehicle Rental'),(117,'Fines'),(119,'Translation Service'),
  (120,'Fixed Asset Purchase'),(122,'Natural Gas'),(123,'Electricity'),(124,'Google Ads'),(125,'Hospitality / Catering'),
  (126,'Profit Share'),(127,'Rent'),(129,'Salary'),(130,'Groceries'),(131,'Printing'),(133,'Accounting Expenses'),
  (134,'Accounting Fee'),(135,'Hotel Expenses'),(136,'Advertising Expenses'),(137,'Server Fee'),(139,'Social Security (Payroll Tax)'),
  (140,'Insurance Payments'),(141,'Social Media Ads'),(142,'Social Responsibility'),(143,'Water'),(144,'Severance Payment'),
  (145,'Technology Expenses'),(146,'Cleaning Expenses'),(147,'Transportation'),(148,'Tax Payment'),
  (110,'Transport / Accommodation / Dues'),(112,'Investment Expenses'),(114,'Rental Expenses'),(116,'Tax / Notary / Bank'),
  (118,'General Expenses'),(121,'Utility Bills'),(128,'Personnel Expenses'),(132,'Accounting Expenses'),(138,'Insurance Payments'),
  (31,'Dental Health'),(32,'Agency'),(33,'Neurosurgery'),(34,'IT / Computers'),(35,'Cafe / Bistro / Restaurant'),(36,'Call Center Team'),
  (37,'Consulting'),(38,'Dance School'),(39,'Dermatology'),(40,'Disinfectant / Hygiene'),(41,'Other'),(42,'Dialysis Center'),
  (43,'Dietitian'),(44,'E-Commerce'),(45,'Education'),(46,'Real Estate'),(47,'Industry / Manufacturing'),(48,'Energy'),
  (49,'General Surgery'),(50,'Food'),(51,'Interventional Radiology'),(52,'Clothing / Fashion'),(53,'Pulmonology'),(54,'Beauty Center'),
  (55,'Hospital'),(56,'Law'),(57,'Nursing Home / Care Home'),(58,'Construction'),(59,'Obstetrics & Gynecology'),(60,'Cardiovascular Surgery'),
  (61,'ENT'),(62,'Cosmetics'),(63,'Medical / Pharma'),(64,'Architecture'),(65,'Furniture'),(66,'Events'),(67,'Orthopedics'),
  (68,'Automotive'),(69,'Plastic Surgery'),(70,'Politics'),(71,'Psychology'),(72,'Hair Transplant'),(73,'Healthcare Institution'),
  (74,'Health Tourism Agency'),(75,'Defense Industry'),(76,'Insurance'),(77,'Sports / Gym'),(78,'Personal'),(79,'Translation'),
  (80,'Commercial Company'),(81,'Tourism / Hospitality'),(82,'Foundation'),(83,'Software')
) v(id, en) where l.id = v.id and coalesce(l.name_en, '') = '';

update services s set name_en = v.en from (values
  (1,'Advertising Management Service on Digital Platforms'),(2,'Loan / Support'),(3,'Call Center Service'),(4,'Cyber Security'),
  (5,'Translation Service'),(6,'Consulting'),(7,'Domain Name'),(8,'Email Hosting'),(9,'Bill Payment'),(10,'Film / Production'),
  (11,'Photo Shoot'),(12,'Graphic Design'),(13,'Graphic Design Consulting Service'),(14,'Profit Sharing'),(15,'Commission - Referral'),
  (16,'Corporate Identity'),(17,'Article / Content Writing (EN)'),(18,'Article / Content Writing (RU)'),(19,'Article / Content Writing (TR)'),
  (20,'Ad Visual / Video'),(21,'Ads Mgmt - Google'),(22,'Ads Mgmt - Social Media'),(23,'Ads Mgmt - Yandex'),(24,'Painting - Oil'),
  (25,'Search Engine Optimization (SEO) Consulting Service'),(26,'SEO Work AR'),(27,'SEO Work DE'),(28,'SEO Work EN'),(29,'SEO Work FA'),
  (30,'SEO Work FR'),(31,'SEO Work PL'),(32,'SEO Work PT'),(33,'SEO Work RU'),(34,'SEO Work TR'),
  (35,'Social Media Management Consulting Service on Digital Platforms'),(36,'Social Media Mgmt. Consulting'),(37,'SSL Certificate'),
  (38,'Traffic and Analytics Consulting Service on Digital Platforms'),(39,'UI / UX Design'),(40,'Video Edit'),(41,'Web Hosting'),
  (42,'Website - Maintenance'),(43,'Website - Language Integration'),(44,'Website - E-commerce'),(45,'Website - HTML/CSS'),
  (46,'Website - Landing Page'),(47,'Website - LMS'),(48,'Website - React / Astro'),(49,'Website - WordPress'),(50,'Website Design Service'),
  (51,'Software Support'),(52,'Social Responsibility')
) v(id, en) where s.id = v.id and s.name_en is null;
