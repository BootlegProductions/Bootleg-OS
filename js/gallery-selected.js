// Curated entries and captions live outside the generated file index.
(() => {
    const selected = {
        slug: 'selected-artwork',
        title: 'Selected Artwork',
        files: [
            {
                name: 'Nuclear Bombshell',
                file: 'assets/gallery/Selected%20Artwork/nuclear-bombshell.webp',
                type: 'webp',
                alt: 'Retro anime-style illustration with a neon-green-haired character and Nuclear Bombshell lettering',
                description: 'The latest lettered version of a retro-anime illustration, with hand-filled shading and a neon-green palette.'
            },
            {
                name: 'Little Fella',
                file: 'assets/gallery/Selected%20Artwork/little-fella.webp',
                type: 'webp',
                alt: 'Hand-drawn character in a title-screen composition framed by blocky pixel scenery',
                description: 'A mock title screen pairing blocky pixel scenery with a hand-drawn character.'
            },
            {
                name: 'By Design',
                file: 'assets/gallery/Selected%20Artwork/by-design.webp',
                type: 'webp',
                alt: 'The words By Design in offset cyan and magenta lettering on textured blue',
                description: 'A typography experiment with offset cyan and magenta on a blue textured field.'
            }
        ]
    };

    const welcomeLoop = {
        name: 'Bootleg OS Welcome Loop',
        file: 'assets/brand/bootleg-os-welcome-loop-2026-12.mp4',
        type: 'mp4',
        poster: 'assets/brand/bootleg-os-welcome-poster-2026-12.jpg',
        description: 'The 18-second animation from the Bootleg OS homepage.'
    };

    const categories = window.GALLERY_CATEGORIES || [];
    window.GALLERY_CATEGORIES = [
        selected,
        ...categories
            .filter(category => category.slug !== selected.slug)
            .map(category => category.slug === 'portfolio-websites-assets'
                ? { ...category, files: [welcomeLoop, ...category.files] }
                : category)
    ];
})();
