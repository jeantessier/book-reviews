const mongoose = require('mongoose')
const { MongoMemoryServer } = require('mongodb-memory-server')

let mongo

module.exports.setUp = async () => {
    mongo = await MongoMemoryServer.create()
    const url = mongo.getUri()

    // The MongoDB driver (7.9+) loads 'os' with a dynamic import(), which Jest's
    // sandbox rejects without --experimental-vm-modules. The driver swallows the
    // error, sends empty client metadata, and the server refuses the handshake.
    // Handing it 'os' directly skips that import.
    await mongoose.connect(url, { runtimeAdapters: { os: require('os') } })
}

module.exports.dropDatabase = async () => {
    if (mongo) {
        await mongoose.connection.dropDatabase()
        await mongoose.connection.close()
        await mongo.stop()
    }
}

module.exports.dropCollections = async () => {
    if (mongo) {
        const collections = mongoose.connection.collections

        for (const key in collections) {
            const collection = collections[key]
            await collection.deleteMany()
        }
    }
}
