const chunks = [];
console.log('Starting memory bomb...');

setInterval(() => {
    chunks.push(Buffer.alloc(50 * 1024 * 1024, 1));
    console.log(`Allocated ${chunks.length * 50} MB`);
}, 200);