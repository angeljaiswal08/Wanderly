# WANDERLY — Your Journey, Your Story.

A travel itinerary planner website built with **HTML5**, **CSS3**, **Vanilla JavaScript**, **IndexedDB**, and **localStorage**—no Node.js, npm, or frontend frameworks required.

## Features

- **500 Curated Destinations (`destinations.js`):** 200 Indian cities, 200 Asian destinations outside India, and 100 destinations across Europe, North America, South America, Africa, and Oceania.
- **Search, Filters & Pagination:** Search by city, country, or region, combine region and travel category filters, and browse 20 destinations per page.
- **Automatic Itinerary Generator:** Generate day-by-day itineraries with morning, afternoon, and evening suggestions, then add, edit, reorder, or delete activities.
- **Travel Budget Calculator:** Track estimated versus actual spending across six categories with a progress bar, currency options, and over-budget warnings.
- **My Trips Dashboard & IndexedDB (`WanderlyDB`):** Save, open, edit, duplicate, and delete trips locally in the browser across refreshes.
- **Backup, Restore & Print/PDF:** Export and import JSON backups, inspect storage counts, and print or save itineraries as PDF using `window.print()`.

## Run Locally with VS Code Live Server

1. Open the `Wanderly` folder in **Visual Studio Code**.
2. Install the **Live Server** extension in VS Code.
3. Right-click `index.html` and select **Open with Live Server**.

## Browser Storage Note

Wanderly stores data locally in your browser (`IndexedDB` database `WanderlyDB` and `localStorage`), not on a cloud server. Clearing browser site data can remove saved trips unless you export a JSON backup first.