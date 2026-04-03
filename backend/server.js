const express = require('express');
const app = express();
const cors = require('cors');
const jwt = require('jsonwebtoken');
require('dotenv').config();
const port = process.env.PORT || 5005;
const { MongoClient, ObjectId, ServerApiVersion } = require('mongodb');

app.use(cors());
app.use(express.json());

const uri = `mongodb+srv://${process.env.DB_USER}:${process.env.DB_PASS}@cluster0.p1xusbx.mongodb.net/?retryWrites=true&w=majority&appName=Cluster0`;
const client = new MongoClient(uri, {
  serverApi: {
    version: ServerApiVersion.v1,
    strict: true,
    deprecationErrors: true,
  }
});

// Verify Token Middleware
const verifyToken = (req, res, next) => {
  if (!req.headers.authorization) {
    return res.status(401).send({ message: 'unauthorized access' });
  }
  const token = req.headers.authorization.split(' ')[1];
  jwt.verify(token, process.env.ACCESS_TOKEN_SECRET, (err, decoded) => {
    if (err) {
      return res.status(401).send({ message: 'unauthorized access' });
    }
    req.decoded = decoded;
    next();
  });
};

// Verify Admin Middleware
const verifyAdmin = async (req, res, next) => {
  const email = req.decoded.email;
  const query = { email: email };
  const user = await usersCollection.findOne(query);
  const isAdmin = user?.role === 'admin';
  if (!isAdmin) {
    return res.status(403).send({ message: 'forbidden access' });
  }
  next();
};

let usersCollection;
let donorsCollection;
let bloodRequestsCollection;

// Function to create permanent admin
async function createPermanentAdmin() {
  try {
    const adminEmail = process.env.ADMIN_EMAIL 
    const adminPassword = process.env.ADMIN_PASSWORD 
    const adminName = process.env.ADMIN_NAME 
    
    // Check if admin already exists
    const existingAdmin = await usersCollection.findOne({ email: adminEmail });
    
    if (!existingAdmin) {
      // Create admin user
      const adminUser = {
        name: adminName,
        email: adminEmail,
        password: adminPassword, // In real app, hash this password
        phone: '+1234567890',
        address: 'Admin Office',
        bloodGroup: 'O+',
        role: 'admin',
        isDonor: false,
        createdAt: new Date(),
        isPermanentAdmin: true
      };
      
      const result = await usersCollection.insertOne(adminUser);
      console.log(`✅ Permanent Admin created successfully!`);
      console.log(`   Email: ${adminEmail}`);
      console.log(`   Password: ${adminPassword}`);
      console.log(`   Name: ${adminName}`);
    } else {
      // Ensure existing admin has correct role
      if (existingAdmin.role !== 'admin') {
        await usersCollection.updateOne(
          { email: adminEmail },
          { $set: { role: 'admin', isPermanentAdmin: true } }
        );
        console.log(`✅ Updated existing user to admin role`);
      }
      console.log(`✅ Permanent Admin already exists: ${adminEmail}`);
    }
  } catch (error) {
    console.error('Error creating permanent admin:', error);
  }
}

async function run() {
  try {
    await client.connect();
    console.log("Connected to MongoDB!");
    
    const db = client.db("BloodDonation");
    usersCollection = db.collection("users");
    donorsCollection = db.collection("donors");
    bloodRequestsCollection = db.collection("bloodRequests");
    
    // Create permanent admin on server start
    await createPermanentAdmin();
    
    app.post('/jwt', async (req, res) => {
      const user = req.body;
      const token = jwt.sign(user, process.env.ACCESS_TOKEN_SECRET, { expiresIn: '7d' });
      res.send({ token });
    });

    app.post('/users', async (req, res) => {
      const user = req.body;
      const query = { email: user.email };
      const existingUser = await usersCollection.findOne(query);
      if (existingUser) {
        return res.send({ message: 'user already exists', insertedId: null });
      }
      const result = await usersCollection.insertOne(user);
      res.send(result);
    });

    app.get('/users', verifyToken, verifyAdmin, async (req, res) => {
      const result = await usersCollection.find().toArray();
      res.send(result);
    });

    app.get('/users/:email', verifyToken, async (req, res) => {
      const email = req.params.email;
      const query = { email: email };
      const user = await usersCollection.findOne(query);
      res.send(user);
    });

    app.get('/users/admin/:email', verifyToken, async (req, res) => {
      const email = req.params.email;
      if (email !== req.decoded.email) {
        return res.status(403).send({ message: 'forbidden access' });
      }
      const query = { email: email };
      const user = await usersCollection.findOne(query);
      let admin = false;
      if (user) {
        admin = user?.role === 'admin';
      }
      res.send({ admin });
    });

    app.patch('/users/admin/:id', verifyToken, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const filter = { _id: new ObjectId(id) };
      const updatedDoc = {
        $set: {
          role: 'admin'
        }
      };
      const result = await usersCollection.updateOne(filter, updatedDoc);
      res.send(result);
    });

    // New endpoint to remove admin (only permanent admin can do this)
    app.patch('/users/remove-admin/:id', verifyToken, verifyAdmin, async (req, res) => {
      try {
        const id = req.params.id;
        const adminEmail = req.decoded.email;
        
        // Check if the requester is the permanent admin
        const permanentAdmin = await usersCollection.findOne({ email: adminEmail, isPermanentAdmin: true });
        
        if (!permanentAdmin) {
          return res.status(403).send({ message: 'Only permanent admin can remove admin privileges' });
        }
        
        const filter = { _id: new ObjectId(id) };
        const updatedDoc = {
          $set: {
            role: 'user'
          }
        };
        const result = await usersCollection.updateOne(filter, updatedDoc);
        res.send(result);
      } catch (error) {
        console.error('Error removing admin:', error);
        res.status(500).send({ message: 'Failed to remove admin' });
      }
    });

    app.patch('/users/profile/:email', verifyToken, async (req, res) => {
      const email = req.params.email;
      const updateData = req.body;
      const filter = { email: email };
      const updatedDoc = {
        $set: {
          name: updateData.name,
          phone: updateData.phone,
          address: updateData.address,
          bloodGroup: updateData.bloodGroup,
          lastDonated: updateData.lastDonated
        }
      };
      const result = await usersCollection.updateOne(filter, updatedDoc);
      res.send(result);
    });

    app.post('/donors', verifyToken, async (req, res) => {
      const donor = req.body;
      const existingDonor = await donorsCollection.findOne({ email: donor.email });
      if (existingDonor) {
        return res.send({ message: 'already a donor', insertedId: null });
      }
      const result = await donorsCollection.insertOne(donor);
      await usersCollection.updateOne(
        { email: donor.email },
        { $set: { role: 'donor', isDonor: true } }
      );
      res.send(result);
    });

    app.get('/donors', async (req, res) => {
      const { bloodGroup, city } = req.query;
      let query = {};
      if (bloodGroup && bloodGroup !== 'all') {
        query.bloodGroup = bloodGroup;
      }
      if (city && city !== 'all') {
        query.city = city;
      }
      const result = await donorsCollection.find(query).toArray();
      res.send(result);
    });

    app.get('/donors/:email', verifyToken, async (req, res) => {
      const email = req.params.email;
      const donor = await donorsCollection.findOne({ email: email });
      res.send(donor);
    });

    app.patch('/donors/status/:id', verifyToken, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const { status } = req.body;
      const filter = { _id: new ObjectId(id) };
      const updatedDoc = {
        $set: { status: status }
      };
      const result = await donorsCollection.updateOne(filter, updatedDoc);
      res.send(result);
    });

    app.patch('/donors/lastDonated/:email', verifyToken, async (req, res) => {
      const email = req.params.email;
      const { lastDonated } = req.body;
      const filter = { email: email };
      const updatedDoc = {
        $set: { lastDonated: lastDonated }
      };
      const result = await donorsCollection.updateOne(filter, updatedDoc);
      await usersCollection.updateOne(filter, { $set: { lastDonated: lastDonated } });
      res.send(result);
    });

    app.post('/blood-requests', verifyToken, async (req, res) => {
      const request = req.body;
      request.createdAt = new Date();
      request.status = 'pending';
      const result = await bloodRequestsCollection.insertOne(request);
      res.send(result);
    });

    app.get('/blood-requests', async (req, res) => {
      const result = await bloodRequestsCollection.find().sort({ createdAt: -1 }).toArray();
      res.send(result);
    });

    app.get('/blood-requests/user/:email', verifyToken, async (req, res) => {
      const email = req.params.email;
      const result = await bloodRequestsCollection.find({ requesterEmail: email }).toArray();
      res.send(result);
    });

    app.patch('/blood-requests/:id', verifyToken, verifyAdmin, async (req, res) => {
      const id = req.params.id;
      const { status } = req.body;
      const filter = { _id: new ObjectId(id) };
      const updatedDoc = {
        $set: { status: status }
      };
      const result = await bloodRequestsCollection.updateOne(filter, updatedDoc);
      res.send(result);
    });

    app.delete('/blood-requests/:id', verifyToken, async (req, res) => {
      const id = req.params.id;
      const query = { _id: new ObjectId(id) };
      const result = await bloodRequestsCollection.deleteOne(query);
      res.send(result);
    });

    app.get('/admin/stats', verifyToken, verifyAdmin, async (req, res) => {
      const totalUsers = await usersCollection.countDocuments();
      const totalDonors = await donorsCollection.countDocuments();
      const totalRequests = await bloodRequestsCollection.countDocuments();
      const pendingRequests = await bloodRequestsCollection.countDocuments({ status: 'pending' });
      
      const bloodGroups = ['A+', 'A-', 'B+', 'B-', 'AB+', 'AB-', 'O+', 'O-'];
      const donorsByGroup = {};
      for (const group of bloodGroups) {
        donorsByGroup[group] = await donorsCollection.countDocuments({ bloodGroup: group });
      }
      
      res.send({
        totalUsers,
        totalDonors,
        totalRequests,
        pendingRequests,
        donorsByGroup
      });
    });

    app.get('/user/stats/:email', verifyToken, async (req, res) => {
      const email = req.params.email;
      const userRequests = await bloodRequestsCollection.countDocuments({ requesterEmail: email });
      const isDonor = await donorsCollection.findOne({ email: email });
      res.send({
        totalRequests: userRequests,
        isDonor: !!isDonor
      });
    });

    // New endpoint to get permanent admin info
    app.get('/admin/permanent', verifyToken, verifyAdmin, async (req, res) => {
      const permanentAdmin = await usersCollection.findOne({ isPermanentAdmin: true });
      res.send({ 
        exists: !!permanentAdmin, 
        email: permanentAdmin?.email,
        name: permanentAdmin?.name 
      });
    });

    console.log("Connected to MongoDB!");
  } finally {
    // Don't close the connection
  }
}

run().catch(console.dir);

app.get('/', (req, res) => {
  res.send('Blood Donation API is running');
});

app.listen(port, () => {
  console.log(`Blood Donation server running on port ${port}`);
});